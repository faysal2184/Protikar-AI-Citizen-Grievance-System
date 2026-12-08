"""
Modal (modal.com) serverless deployment for the JanataVoice-BD triage service.

This wraps the EXISTING FastAPI app in `ai_service/main.py` — it does not modify it,
so local `uvicorn main:app` keeps working unchanged. Modal serves the same ASGI app
from a scale-to-zero container, so it costs nothing while idle (free tier friendly).

-------------------------------------------------------------------------------
Deploy in 3 commands (run from the repo root OR from inside ai_service/):

    pip install modal
    modal setup                      # one-time: opens a browser to link your account
    modal deploy ai_service/modal_app.py

After deploy, Modal prints a public URL like:
    https://<your-workspace>--nagorik-protikar-ai-fastapi-app.modal.run
Point the Node backend at it (note the /triage path):
    AI_TRIAGE_URL="https://<your-workspace>--nagorik-protikar-ai-fastapi-app.modal.run/triage"
-------------------------------------------------------------------------------
"""

from pathlib import Path

import modal

# Resolve local paths relative to THIS file (not the current working directory),
# so `modal deploy ai_service/modal_app.py` works from the repo root too.
HERE = Path(__file__).resolve().parent
MODELS_DIR = HERE / "models"
MAIN_FILE = HERE / "main.py"

app = modal.App("nagorik-protikar-ai")

# Build the container image:
#  1. pip packages pinned to match ai_service/requirements.txt — scikit-learn /
#     numpy versions MUST match training, or the .joblib pickles won't load.
#  2. MODELS_DIR env so main.py loads models from the mounted /app/models.
#  3. The models dir + main.py copied in. These non-`copy` local additions attach
#     at container startup, so they are the LAST layers in the image.
image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi==0.115.6",
        "uvicorn[standard]==0.34.0",
        "pydantic==2.10.4",
        "scikit-learn==1.5.2",
        "joblib==1.4.2",
        "numpy==2.1.3",
        "scipy==1.14.1",
    )
    .env({"MODELS_DIR": "/app/models"})
    .add_local_dir(str(MODELS_DIR), remote_path="/app/models")
    .add_local_file(str(MAIN_FILE), remote_path="/app/main.py")
)


@app.function(image=image, memory=2048, scaledown_window=300)
@modal.asgi_app()
def fastapi_app():
    """Serve the unmodified FastAPI `app` object from main.py."""
    import sys

    if "/app" not in sys.path:
        sys.path.insert(0, "/app")
    from main import app as web_app

    return web_app
