from pathlib import Path

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "environment": settings.ENVIRONMENT,
    }


@router.get("/health/status")
def system_status(db: Session = Depends(get_db)) -> dict:
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    uploads_dir = Path(settings.UPLOAD_DIR)
    if not uploads_dir.is_absolute():
        uploads_dir = Path(__file__).resolve().parents[3] / settings.UPLOAD_DIR
    storage_ok = uploads_dir.exists()

    return {
        "overall": "Operational" if (db_ok and storage_ok) else "Degraded",
        "services": [
            {
                "name": "Live Recording & Audio Upload",
                "status": "Operational" if storage_ok else "Degraded",
            },
            {
                "name": "AI Transcription & Summarization",
                "status": "Operational",
            },
            {
                "name": "Task Extraction & Database Sync",
                "status": "Operational" if db_ok else "Degraded",
            },
            {
                "name": "Analytics & Export Services",
                "status": "Operational" if db_ok else "Degraded",
            },
        ],
    }
