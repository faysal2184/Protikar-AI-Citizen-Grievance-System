# JanataVoice-BD triage microservice
# Builds a CPU-only image suitable for free Hugging Face Spaces (Docker SDK),
# which routes public traffic to container port 7860.
FROM python:3.11-slim

# Avoid interactive prompts; keep Python output unbuffered for live logs.
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=7860

WORKDIR /app

# Install dependencies first for better layer caching.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# App code + trained models (the models/ dir ships inside the image).
COPY main.py .
COPY models/ ./models/

# Hugging Face Spaces expects the app on 7860.
EXPOSE 7860

# Bind to the platform-provided PORT (defaults to 7860).
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-7860}"]
