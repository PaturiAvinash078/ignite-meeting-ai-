import json
from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.core.database import get_db
from app.models.meeting import SupportTicket, UserSettings
from app.models.user import User
from app.schemas.meeting import SettingsUpdateRequest, SupportTicketRequest

router = APIRouter(tags=["settings & support"])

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

    profile = {
        "fullName": (current_user.full_name if current_user and current_user.full_name else "Abhinash"),
        "email": (current_user.email if current_user and current_user.email else "abhinash@clarioai.app"),
        "avatarDataUrl": (current_user.avatar_url if current_user and current_user.avatar_url else ""),
    }

    return {
        "profile": profile,
        "notifications": _safe_loads(row.notifications_json, DEFAULT_NOTIFICATIONS)
        if row
        else dict(DEFAULT_NOTIFICATIONS),
        "preferences": _safe_loads(row.preferences_json, DEFAULT_PREFERENCES)
        if row
        else dict(DEFAULT_PREFERENCES),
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

    row.notifications_json = json.dumps({**DEFAULT_NOTIFICATIONS, **payload.notifications})
    row.preferences_json = json.dumps({**DEFAULT_PREFERENCES, **payload.preferences})
    row.ai_json = json.dumps({**DEFAULT_AI, **payload.ai})

    if current_user and payload.profile:
        if payload.profile.get("fullName"):
            current_user.full_name = str(payload.profile["fullName"]).strip()[:120]
        if payload.profile.get("avatarDataUrl") is not None:
            avatar = str(payload.profile.get("avatarDataUrl") or "")
            if len(avatar) <= 500:
                current_user.avatar_url = avatar or None

    db.commit()
    return get_settings_endpoint(db=db, current_user=current_user)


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
