from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.analytics import OverviewAnalyticsResponse
from app.services.meeting_service import compute_overview_analytics

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/overview", response_model=OverviewAnalyticsResponse)
def get_overview_analytics(
    db: Session = Depends(get_db),
) -> OverviewAnalyticsResponse:
    return compute_overview_analytics(db)
