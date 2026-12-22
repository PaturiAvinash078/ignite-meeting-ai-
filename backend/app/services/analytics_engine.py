from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.meeting import Meeting
from app.models.task import Task


def compute_analytics(db: Session, *, user_id: str | None, range_key: str) -> dict[str, Any]:
    """Compute real-time analytics directly from live SQLite meetings & tasks."""
    now = datetime.now(UTC)

    if range_key == "month":
        cutoff = now - timedelta(days=30)
        label = "This Month"
        subtitle = "Meetings conducted across days of the week (last 30 days)"
    elif range_key == "year":
        cutoff = now - timedelta(days=365)
        label = "This Year"
        subtitle = "Meetings conducted across days of the week (last 12 months)"
    else:
        range_key = "week"
        cutoff = now - timedelta(days=7)
        label = "This Week"
        subtitle = "Meetings conducted across the week"

    mtg_query = db.query(Meeting)
    task_query = db.query(Task)
    if user_id:
        mtg_query = mtg_query.filter(Meeting.user_id == user_id)
        task_query = task_query.filter(Task.user_id == user_id)
    else:
        mtg_query = mtg_query.filter(Meeting.user_id.is_(None))
        task_query = task_query.filter(Task.user_id.is_(None))

    all_meetings = mtg_query.all()
    all_tasks = task_query.all()

    def _in_range(dt: datetime | None) -> bool:
        if not dt:
            return True
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt >= cutoff

    filtered_meetings = [m for m in all_meetings if _in_range(m.created_at)]
    meeting_ids = {m.id for m in filtered_meetings}
    filtered_tasks = [t for t in all_tasks if t.meeting_id in meeting_ids or _in_range(t.created_at)]

    total_meetings = len(filtered_meetings)
    total_seconds = sum(max(0, int(m.duration_seconds or 0)) for m in filtered_meetings)
    hours_float = round(total_seconds / 3600.0, 1)
    meeting_hours = f"{int(hours_float) if hours_float.is_integer() else hours_float} hrs"

    tasks_extracted = len(filtered_tasks)
    completed_count = sum(1 for t in filtered_tasks if t.status == "Completed" or t.completed)
    in_progress_count = sum(1 for t in filtered_tasks if t.status == "In Progress")
    pending_count = sum(
        1 for t in filtered_tasks if t.status not in ("Completed", "In Progress") and not t.completed
    )

    completion_rate = round((completed_count / tasks_extracted) * 100) if tasks_extracted > 0 else 0

    day_names = [
        ("Mon", "Monday"),
        ("Tue", "Tuesday"),
        ("Wed", "Wednesday"),
        ("Thu", "Thursday"),
        ("Fri", "Friday"),
        ("Sat", "Saturday"),
        ("Sun", "Sunday"),
    ]
    day_counts = [0] * 7
    for m in filtered_meetings:
        dt = m.created_at or now
        day_counts[dt.weekday()] += 1

    activity = [
        {"day": short, "fullDay": full, "value": day_counts[idx]}
        for idx, (short, full) in enumerate(day_names)
    ]

    return {
        "range": range_key,
        "label": label,
        "activitySubtitle": subtitle,
        "totalMeetings": total_meetings,
        "meetingHours": meeting_hours,
        "tasksExtracted": tasks_extracted,
        "tasksCompleted": completed_count,
        "completionRate": completion_rate,
        "taskStatus": {
            "completed": completed_count,
            "inProgress": in_progress_count,
            "pending": pending_count,
        },
        "activity": activity,
    }
