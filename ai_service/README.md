# JanataVoice-BD — AI Grievance Triage Microservice

100% free, CPU-only FastAPI service wrapping the custom-trained scikit-learn models.
Implements the 4-layer Gated Triage pipeline (`POST /triage`, `GET /health`).

## Run locally (2 commands)

```bash
# 1. Install deps (use a fresh venv; Python 3.10–3.12 recommended)
cd ai_service && python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt

# 2. Start the service on port 8000 (matches the app's AI_TRIAGE_URL default)
uvicorn main:app --reload --port 8000
```

### Test `/triage` with curl

```bash
curl -s -X POST http://127.0.0.1:8000/triage \
  -H "Content-Type: application/json" \
  -d '{"complaint_text":"আমাদের ১২ নম্বর ওয়ার্ডের রাস্তার বিদ্যুতের তার ছিঁড়ে ঝুলছে, যেকোনো সময় দুর্ঘটনা ঘটতে পারে।","area_type":"urban","language_style":"bangla"}' | python -m json.tool
```

Health check: `curl -s http://127.0.0.1:8000/health`

## Deploy free (serverless) on Modal

Scale-to-zero — costs nothing while idle. Uses `modal_app.py`, which wraps the
same `main:app` without changing it.

```bash
pip install modal
modal setup                          # one-time: links your Modal account in the browser
modal deploy ai_service/modal_app.py
```

Modal prints a public URL; point the Node backend at it (keep the `/triage` path):

```
AI_TRIAGE_URL="https://<your-workspace>--nagorik-protikar-ai-fastapi-app.modal.run/triage"
```

## Deploy free on Hugging Face Spaces

Create a **Docker** Space and push this `ai_service/` folder (including `models/`).
The Space serves on port **7860** automatically. Then set the app's
`AI_TRIAGE_URL=https://<your-space>.hf.space/triage`.

## Notes

- scikit-learn pickles are version-sensitive. If the `.joblib` files fail to load,
  pin `scikit-learn`/`numpy` in `requirements.txt` to your training versions.
- The Node backend (`src/server/aiTriageService.ts`) calls this service with a 5s
  timeout and gracefully falls back (Gemini → rule-based mock) if it is unreachable,
  so the app never crashes when this service is down.
