FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/home/user \
    CLARIO_DATA_DIR=/home/user/.clario_ai \
    HF_HOME=/home/user/.cache/huggingface \
    WHISPER_MODEL=small \
    ENVIRONMENT=staging \
    COOKIE_SECURE=true \
    OTP_DEBUG_RETURN_CODE=true \
    PORT=7860

RUN useradd -m -u 1000 user
WORKDIR /app

# Install backend dependencies (includes faster-whisper + PyAV for offline EN/TE/HI speech-to-text)
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy full-stack app (FastAPI serves frontend/ directly at /)
COPY backend /app/backend
COPY frontend /app/frontend

RUN mkdir -p /home/user/.clario_ai/uploads/avatars /home/user/.cache/huggingface && \
    chown -R user:user /app /home/user

USER user

# Pre-download multilingual Whisper small model during build so first audio transcription is instant
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

WORKDIR /app/backend
EXPOSE 7860

CMD ["sh", "-c", "python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
