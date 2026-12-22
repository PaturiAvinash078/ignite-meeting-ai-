from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.api.routes.meetings import _seed_initial_meetings_if_empty
from app.core.database import get_db
from app.models.user import User
from app.services.analytics_engine import compute_analytics

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("")
def get_analytics(
    range_key: str = Query(default="week", alias="range"),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    _seed_initial_meetings_if_empty(db, current_user)
    return compute_analytics(
        db,
        user_id=current_user.id if current_user else None,
        range_key=range_key,
    )
