import base64
import json
import os
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.core.config import settings
from app.core.database import get_db
from app.core.storage import (
    get_upload_dir,
    is_supabase_storage_configured,
    resolve_stored_file,
    upload_to_supabase_storage,
)
from app.models.meeting import SupportTicket, UserSettings
from app.models.user import User
from app.schemas.meeting import SettingsUpdateRequest, SupportTicketRequest

router = APIRouter(tags=["settings & support"])

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}


def _get_avatar_dir() -> Path:
    avatar_dir = get_upload_dir(settings.UPLOAD_DIR) / "avatars"
    avatar_dir.mkdir(parents=True, exist_ok=True)
    return avatar_dir

DEFAULT_NOTIFICATIONS = {
    "meetingSummary": True,
    "taskAssignment": True,
    "taskDeadline": True,
    "meetingFollowup": True,
}
DEFAULT_PREFERENCES = {
    "theme": "dark",
    "language": "English",
    "timezone": "Asia/Kolkata",
}
DEFAULT_AI = {
    "summaryLength": "detailed",
    "autoTaskExtraction": True,
    "speakerIdentification": True,
    "defaultExportFormat": "txt",
    "dataRetention": "forever",
}


def _safe_loads(raw: str, fallback: dict[str, Any]) -> dict[str, Any]:
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return {**fallback, **parsed}
    except Exception:
        pass
    return dict(fallback)


@router.get("/settings")
def get_settings_endpoint(
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    key = current_user.id if current_user else "default"
    row = db.query(UserSettings).filter(UserSettings.user_id == key).first()
    prefs = _safe_loads(row.preferences_json, DEFAULT_PREFERENCES) if row else dict(DEFAULT_PREFERENCES)

    avatar_url = ""
    if current_user and current_user.avatar_url:
        avatar_url = current_user.avatar_url
    elif prefs.get("avatarUrl"):
        avatar_url = str(prefs.get("avatarUrl"))

    # Keep avatarUrl out of preferences payload so PUT /settings never resurrects a removed avatar
    clean_prefs = {k: v for k, v in prefs.items() if k != "avatarUrl"}

    profile = {
        "fullName": (current_user.full_name if current_user and current_user.full_name else "Abhinash"),
        "email": (current_user.email if current_user and current_user.email else "abhinash@clarioai.app"),
        "avatarDataUrl": avatar_url,
    }

    return {
        "profile": profile,
        "notifications": _safe_loads(row.notifications_json, DEFAULT_NOTIFICATIONS)
        if row
        else dict(DEFAULT_NOTIFICATIONS),
        "preferences": clean_prefs,
        "ai": _safe_loads(row.ai_json, DEFAULT_AI) if row else dict(DEFAULT_AI),
    }


@router.put("/settings")
def update_settings_endpoint(
    payload: SettingsUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    key = current_user.id if current_user else "default"
    row = db.query(UserSettings).filter(UserSettings.user_id == key).first()
    if not row:
        row = UserSettings(user_id=key)
        db.add(row)

    existing_prefs = _safe_loads(row.preferences_json, DEFAULT_PREFERENCES)
    incoming_prefs = {k: v for k, v in payload.preferences.items() if k != "avatarUrl"}
    merged_prefs = {**existing_prefs, **incoming_prefs}

    row.notifications_json = json.dumps({**DEFAULT_NOTIFICATIONS, **payload.notifications})
    row.preferences_json = json.dumps(merged_prefs)
    row.ai_json = json.dumps({**DEFAULT_AI, **payload.ai})

    if current_user and payload.profile:
        if payload.profile.get("fullName"):
            current_user.full_name = str(payload.profile["fullName"]).strip()[:120]

    db.commit()
    return get_settings_endpoint(db=db, current_user=current_user)


@router.post("/settings/avatar")
async def upload_profile_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, str]:
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Use PNG, JPG, JPEG, WEBP, or GIF.",
        )

    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Profile image must be smaller than 5 MB.",
        )

    stored_name = f"avatar_{uuid4().hex}{ext}"
    avatar_url = ""
    if is_supabase_storage_configured():
        public_url = await upload_to_supabase_storage(
            f"avatars/{stored_name}",
            content,
            content_type=file.content_type,
        )
        if public_url:
            avatar_url = public_url

    if not avatar_url:
        if os.environ.get("VERCEL") and len(content) <= 750 * 1024:
            # Persist avatar directly in Supabase Postgres when Vercel serverless has no Storage bucket configured
            mime = file.content_type or f"image/{ext.lstrip('.')}"
            avatar_url = f"data:{mime};base64,{base64.b64encode(content).decode('ascii')}"
        else:
            avatar_dir = _get_avatar_dir()
            (avatar_dir / stored_name).write_bytes(content)
            avatar_url = f"{settings.API_V1_PREFIX}/settings/avatar/{stored_name}"

    key = current_user.id if current_user else "default"
    row = db.query(UserSettings).filter(UserSettings.user_id == key).first()
    if not row:
        row = UserSettings(user_id=key)
        db.add(row)
    prefs = _safe_loads(row.preferences_json, DEFAULT_PREFERENCES)
    prefs["avatarUrl"] = avatar_url
    row.preferences_json = json.dumps(prefs)

    if current_user:
        current_user.avatar_url = avatar_url

    db.commit()
    return {"avatarUrl": avatar_url, "message": "Profile picture uploaded successfully."}


@router.get("/settings/avatar/{filename}")
def get_profile_avatar(filename: str) -> FileResponse:
    file_path = resolve_stored_file(filename, settings.UPLOAD_DIR, subdir="avatars")
    if not file_path or not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
    return FileResponse(path=str(file_path))


@router.delete("/settings/avatar")
def delete_profile_avatar(
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, str]:
    key = current_user.id if current_user else "default"
    old_url = (current_user.avatar_url if current_user else None) or ""
    row = db.query(UserSettings).filter(UserSettings.user_id == key).first()
    if row:
        prefs = _safe_loads(row.preferences_json, DEFAULT_PREFERENCES)
        old_url = old_url or str(prefs.get("avatarUrl") or "")
        prefs.pop("avatarUrl", None)
        row.preferences_json = json.dumps(prefs)
    if current_user:
        current_user.avatar_url = None
    if old_url and "/avatar/" in old_url:
        old_file = resolve_stored_file(
            Path(old_url.split("/avatar/")[-1]).name,
            settings.UPLOAD_DIR,
            subdir="avatars",
        )
        if old_file and old_file.exists():
            try:
                old_file.unlink()
            except OSError:
                pass
    db.commit()
    return {"message": "Profile picture removed."}


@router.post("/support", status_code=status.HTTP_201_CREATED)
def submit_support_ticket(
    payload: SupportTicketRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ticket = SupportTicket(
        category=payload.category.strip(),
        email=payload.email.strip(),
        message=payload.message.strip(),
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return {
        "id": ticket.id,
        "message": f"Support ticket #{ticket.id[:8]} received for {ticket.category}.",
    }
