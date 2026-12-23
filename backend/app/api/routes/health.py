import os
from typing import Any

from fastapi import APIRouter

from app.core.config import settings
from app.core.database import check_database_health
from app.core.storage import is_supabase_storage_configured
from app.services.stt_ai_service import is_stt_ai_configured

router = APIRouter(tags=["health"])


def _active_ai_provider() -> str:
    if is_stt_ai_configured():
        return "STT.ai (Whisper Large V3 Turbo)"
    if (settings.GEMINI_API_KEY or "").strip():
        return f"Google Gemini ({settings.GEMINI_MODEL})"
    if (settings.GROQ_API_KEY or "").strip():
        return f"Groq Cloud ({settings.GROQ_WHISPER_MODEL})"
    if (settings.OPENAI_API_KEY or "").strip():
        return f"OpenAI Cloud ({settings.OPENAI_WHISPER_MODEL})"
    if os.environ.get("VERCEL"):
        return "Browser Live Captions & Transcript NLP"
    return "Local Offline Whisper"


@router.get("/health")
def health_check() -> dict[str, Any]:
    db_health = check_database_health()
    storage_mode = (
        "supabase"
        if is_supabase_storage_configured()
        else ("ephemeral-tmp" if os.environ.get("VERCEL") else "local")
    )
    return {
        "status": "ok" if db_health["connected"] else "degraded",
        "app": settings.APP_NAME,
        "environment": settings.ENVIRONMENT,
        "hosting": "vercel" if os.environ.get("VERCEL") else "server",
        "database": db_health,
        "storage": {
            "provider": storage_mode,
            "persistent": storage_mode != "ephemeral-tmp",
        },
        "ai": {
            "provider": _active_ai_provider(),
            "cloudSttConfigured": bool(
                is_stt_ai_configured()
                or (settings.GEMINI_API_KEY or "").strip()
                or (settings.GROQ_API_KEY or "").strip()
                or (settings.OPENAI_API_KEY or "").strip()
            ),
        },
    }
