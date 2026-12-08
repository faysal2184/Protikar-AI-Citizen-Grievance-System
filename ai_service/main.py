"""
JanataVoice-BD — AI Grievance Triage Microservice
==================================================
A lightweight, 100% free, CPU-only FastAPI service that serves the custom-trained
scikit-learn models for the Nagorik Protikar grievance grid.

It implements the exact 4-layer Gated Triage pipeline:

  Layer 0  Deterministic pre-gate   (length / Bangla-ratio sanity check)
  Layer 1  Validity gate            (grievance vs. chit-chat / out-of-scope)
  Layer 2  Multi-target routing     (7 targets + confidence abstention)
  Layer 3  Clarifying questions     (missing location / undetermined unit / overlap)

Endpoints:
  POST /triage   { complaint_text, area_type, language_style }
  GET  /health

Run locally (port 8000 — matches the app's AI_TRIAGE_URL default):
  uvicorn main:app --reload --port 8000

Deploy free on Hugging Face Spaces (Docker) — serves on port 7860 by default.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

try:
    import joblib
    import numpy as np
except Exception as exc:  # pragma: no cover - import guard for clearer errors
    raise RuntimeError(
        "joblib/numpy are required. Install with `pip install -r requirements.txt`."
    ) from exc


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
MODELS_DIR = Path(os.environ.get("MODELS_DIR", Path(__file__).parent / "models"))

TARGETS: List[str] = [
    "ministry",
    "department_directorate",
    "field_unit_role",
    "category",
    "sla_tier",
    "is_emergency",
    "jurisdiction_ambiguity",
]

# Targets that must abstain below the confidence floor (Layer 2).
ABSTAIN_TARGETS = ("department_directorate", "field_unit_role")
ABSTAIN_LABEL = "নির্ধারণ করা যায়নি"
ABSTAIN_THRESHOLD = 0.50

# Deterministic pre-gate (Layer 0)
MIN_TEXT_LEN = 15
MIN_BANGLA_RATIO = 0.15
MIN_WORD_COUNT = 6

# Validity gate (Layer 1)
VALIDITY_FLOOR = 0.15

# Emergency auto-dispatch (Layer 2)
EMERGENCY_CONF_FLOOR = 0.60

# Location keywords (Layer 3)
LOCATION_KEYWORDS = [
    "ward", "ওয়ার্ড", "holding", "road", "রাস্তা", "মহল্লা",
    "এলাকা", "উপজেলা", "ইউনিয়ন", "পৌরসভা", "সিটি",
]

_BANGLA_RE = re.compile(r"[ঀ-৿]")


# ---------------------------------------------------------------------------
# Model loading (lazy, fault-tolerant so /health can report status)
# ---------------------------------------------------------------------------
class ModelBundle:
    def __init__(self) -> None:
        self.ready = False
        self.error: Optional[str] = None
        self.vectorizer = None
        self.models: Dict[str, Any] = {}
        self.encoders: Dict[str, Any] = {}
        self.gate_vectorizer = None
        self.gate_model = None

    def load(self) -> None:
        try:
            pipeline = joblib.load(MODELS_DIR / "janatavoice_fast_pipeline.joblib")
            self.vectorizer = pipeline["vectorizer"]
            self.models = pipeline["models"]
            pipeline_encoders = pipeline.get("label_encoders", {}) or {}

            gate = joblib.load(MODELS_DIR / "janatavoice_validity_gate.joblib")
            self.gate_vectorizer = gate["gate_vectorizer"]
            self.gate_model = gate["gate_model"]

            # Standalone encoders act as a fallback; pipeline encoders win on conflict.
            standalone: Dict[str, Any] = {}
            standalone_path = MODELS_DIR / "label_encoders.joblib"
            if standalone_path.exists():
                loaded = joblib.load(standalone_path)
                if isinstance(loaded, dict):
                    standalone = loaded
            self.encoders = {**standalone, **pipeline_encoders}

            self.ready = True
            self.error = None
        except Exception as exc:  # keep the service up; report via /health and 503s
            self.ready = False
            self.error = f"{type(exc).__name__}: {exc}"

    # -- helpers --------------------------------------------------------------
    def decode(self, target: str, encoded: Any) -> str:
        le = self.encoders.get(target)
        if le is not None:
            try:
                return str(le.inverse_transform([encoded])[0])
            except Exception:
                pass
        return str(encoded)

    def predict(self, target: str, X) -> tuple[str, float]:
        clf = self.models[target]
        if hasattr(clf, "predict_proba"):
            proba = clf.predict_proba(X)[0]
            best = int(np.argmax(proba))
            encoded = clf.classes_[best]
            return self.decode(target, encoded), float(proba[best])
        # Classifier without probabilities — fall back to a hard prediction.
        encoded = clf.predict(X)[0]
        return self.decode(target, encoded), 1.0


BUNDLE = ModelBundle()


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------
app = FastAPI(title="JanataVoice-BD Triage", version="1.0.0")

# Enable CORS for all origins so local + deployed apps can call the service.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    BUNDLE.load()


class TriageRequest(BaseModel):
    complaint_text: str
    area_type: str = "urban"
    language_style: str = "banglish"


def bangla_ratio(text: str) -> float:
    stripped = [c for c in text if not c.isspace()]
    if not stripped:
        return 0.0
    bangla = len(_BANGLA_RE.findall(text))
    return bangla / len(stripped)


def is_truthy(value: Any) -> bool:
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    s = str(value).strip().lower()
    return s in {"1", "true", "yes", "y", "emergency", "high", "হ্যাঁ", "জরুরি"}


def _reject(reason: str, **extra: Any) -> Dict[str, Any]:
    payload = {
        "is_valid": False,
        "status": "❌ অবৈধ ইনপুট",
        "reason": reason,
    }
    payload.update(extra)
    return payload


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok" if BUNDLE.ready else "degraded",
        "models_loaded": BUNDLE.ready,
        "error": BUNDLE.error,
        "targets": [t for t in TARGETS if t in BUNDLE.models] if BUNDLE.ready else [],
        "models_dir": str(MODELS_DIR),
    }


@app.post("/triage")
def triage(req: TriageRequest) -> Dict[str, Any]:
    if not BUNDLE.ready:
        # Signal the caller (the Node service) to use its graceful fallback.
        return {
            "is_valid": False,
            "status": "⚠️ সার্ভিস প্রস্তুত নয়",
            "reason": "AI models are not loaded on the server.",
            "service_unavailable": True,
            "error": BUNDLE.error,
        }

    text = (req.complaint_text or "").strip()

    # ---- Layer 0: Deterministic pre-gate ---------------------------------
    if len(text) < MIN_TEXT_LEN:
        return _reject(
            "অভিযোগটি খুবই সংক্ষিপ্ত। অনুগ্রহ করে সমস্যাটি বিস্তারিতভাবে লিখুন (কমপক্ষে ১৫ অক্ষর)।",
            layer="L0_length",
        )

    ratio = bangla_ratio(text)
    word_count = len(text.split())
    if ratio < MIN_BANGLA_RATIO and word_count < MIN_WORD_COUNT:
        return _reject(
            "ইনপুটটি বৈধ অভিযোগ হিসেবে শনাক্ত করা যায়নি। অনুগ্রহ করে বাংলায় সমস্যাটি স্পষ্টভাবে বর্ণনা করুন।",
            layer="L0_bangla_ratio",
        )

    # ---- Layer 1: Validity gate ------------------------------------------
    try:
        gate_X = BUNDLE.gate_vectorizer.transform([text])
        validity_score = float(BUNDLE.gate_model.predict_proba(gate_X)[0][1])
    except Exception as exc:
        return {
            "is_valid": False,
            "status": "⚠️ সার্ভিস ত্রুটি",
            "reason": f"Validity gate failed: {exc}",
            "service_unavailable": True,
        }

    if validity_score < VALIDITY_FLOOR:
        return _reject(
            "এটি একটি বৈধ নাগরিক অভিযোগ বলে মনে হচ্ছে না (সুযোগ-বহির্ভূত বা অপ্রাসঙ্গিক)। "
            "অনুগ্রহ করে একটি প্রকৃত সেবা-সংক্রান্ত সমস্যা লিখুন।",
            layer="L1_validity_gate",
            validity_score=round(validity_score, 4),
        )

    # ---- Layer 2: Multi-target routing + confidence abstention -----------
    formatted = f"[AREA: {req.area_type}] [LANG: {req.language_style}] {text}"
    X = BUNDLE.vectorizer.transform([formatted])

    predictions: Dict[str, Dict[str, Any]] = {}
    for target in TARGETS:
        if target in BUNDLE.models:
            label, conf = BUNDLE.predict(target, X)
            predictions[target] = {"label": label, "confidence": round(conf, 4)}

    for target in ABSTAIN_TARGETS:
        if target in predictions and predictions[target]["confidence"] < ABSTAIN_THRESHOLD:
            predictions[target]["label"] = ABSTAIN_LABEL

    emergency = predictions.get("is_emergency", {})
    is_emergency = is_truthy(emergency.get("label")) if emergency else False
    emergency_conf = float(emergency.get("confidence", 0.0)) if emergency else 0.0
    dispatch_999_alert = bool(is_emergency and emergency_conf >= EMERGENCY_CONF_FLOOR)

    # ---- Layer 3: Clarifying questions -----------------------------------
    lower = text.lower()
    has_location = any(kw.lower() in lower for kw in LOCATION_KEYWORDS)

    clarifications: List[str] = []
    if not has_location:
        clarifications.append(
            "অভিযোগের নির্দিষ্ট অবস্থান উল্লেখ করুন (ওয়ার্ড / রোড / হোল্ডিং / এলাকা / উপজেলা / ইউনিয়ন)।"
        )

    dept_label = predictions.get("department_directorate", {}).get("label")
    unit_label = predictions.get("field_unit_role", {}).get("label")
    if dept_label == ABSTAIN_LABEL or unit_label == ABSTAIN_LABEL:
        clarifications.append(
            "দায়িত্বপ্রাপ্ত দপ্তর/ইউনিট নির্ধারণ করা যায়নি। অনুগ্রহ করে সমস্যাটি আরও সুনির্দিষ্টভাবে বর্ণনা করুন।"
        )

    if predictions.get("jurisdiction_ambiguity", {}).get("label") == "dual_agency_overlap":
        clarifications.append(
            "এই সমস্যাটি একাধিক সংস্থার আওতাধীন হতে পারে — মূল সমস্যাটি কোনটি তা স্পষ্ট করুন।"
        )

    # Overall confidence = mean of the actionable routing targets present.
    routing_keys = ["department_directorate", "field_unit_role", "category", "sla_tier"]
    confs = [predictions[k]["confidence"] for k in routing_keys if k in predictions]
    overall_confidence = round(sum(confs) / len(confs), 4) if confs else 0.0

    return {
        "is_valid": True,
        "status": "✅ বৈধ অভিযোগ",
        "validity_score": round(validity_score, 4),
        "predictions": predictions,
        "dispatch_999_alert": dispatch_999_alert,
        "has_location": has_location,
        "clarifications": clarifications,
        "needs_clarification": len(clarifications) > 0,
        "overall_confidence": overall_confidence,
    }


if __name__ == "__main__":
    import uvicorn

    # Default 7860 for Hugging Face Spaces; override with PORT (e.g. 8000 locally).
    port = int(os.environ.get("PORT", "7860"))
    uvicorn.run("main:app", host="0.0.0.0", port=port)
