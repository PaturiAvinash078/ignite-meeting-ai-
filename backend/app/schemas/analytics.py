from pydantic import BaseModel


class OverviewAnalyticsResponse(BaseModel):
    total_meetings: int
    recorded_count: int
    uploaded_count: int
    upcoming_count: int
    completed_count: int
    pending_count: int
    total_tasks: int
    completed_tasks: int
    urgent_or_important_tasks: int
