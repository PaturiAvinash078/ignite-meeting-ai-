from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.api.routes.meetings import serialize_task
from app.core.database import get_db
from app.models.meeting import Meeting
from app.models.task import Task
from app.models.user import User
from app.schemas.meeting import TaskCreateRequest, TaskUpdateRequest

router = APIRouter(prefix="/tasks", tags=["tasks"])


def _format_short_date(iso_str: str) -> str:
    try:
        y, m, d = [int(x) for x in iso_str.split("-")]
        return date(y, m, d).strftime("%b %d, %Y")
    except Exception:
        return iso_str or "Upcoming"


@router.get("")
def list_tasks(
    status_filter: str | None = Query(default=None, alias="status"),
    meeting_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> list[dict[str, Any]]:
    query = db.query(Task)
    if current_user:
        query = query.filter(Task.user_id == current_user.id)
    else:
        query = query.filter(Task.user_id.is_(None))
    if meeting_id:
        query = query.filter(Task.meeting_id == meeting_id)
    if status_filter and status_filter.lower() != "all":
        query = query.filter(Task.status.ilike(status_filter))

    tasks = query.order_by(Task.created_at.desc()).all()
    results = [serialize_task(t) for t in tasks]
    if q and q.strip():
        needle = q.strip().lower()
        results = [
            t
            for t in results
            if needle in t["title"].lower()
            or needle in t["assignee"].lower()
            or needle in t["priority"].lower()
        ]
    return results


def _assert_task_access(task: Task | None, current_user: User | None) -> Task:
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    if task.user_id is not None:
        if not current_user or task.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


@router.post("", status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreateRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    mtg = db.get(Meeting, payload.meetingId)
    if not mtg or (mtg.user_id is not None and (not current_user or mtg.user_id != current_user.id)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source meeting not found")

    st = payload.status if payload.status in ("Pending", "In Progress", "Completed") else "Pending"
    due_iso = payload.dueIso or (date.today() + timedelta(days=1)).isoformat()

    task = Task(
        meeting_id=mtg.id,
        user_id=current_user.id if current_user else mtg.user_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        assignee=payload.assignee.strip() or "Unassigned",
        priority=payload.priority or "Medium",
        status=st,
        completed=st == "Completed",
        due_iso=due_iso,
        due_date=payload.dueDate or _format_short_date(due_iso),
        source_quote=payload.sourceQuote,
        source_time=payload.sourceTime,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.patch("/{task_id}")
def update_task(
    task_id: str,
    payload: TaskUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    task = _assert_task_access(db.get(Task, task_id), current_user)

    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.description is not None:
        task.description = payload.description.strip()
    if payload.assignee is not None:
        task.assignee = payload.assignee.strip() or "Unassigned"
    if payload.priority is not None:
        task.priority = payload.priority
    if payload.status is not None and payload.status in ("Pending", "In Progress", "Completed"):
        task.status = payload.status
        task.completed = payload.status == "Completed"
    elif payload.completed is not None:
        task.completed = payload.completed
        task.status = "Completed" if payload.completed else "Pending"
    if payload.dueIso is not None:
        task.due_iso = payload.dueIso
        task.due_date = payload.dueDate or _format_short_date(payload.dueIso)
    elif payload.dueDate is not None:
        task.due_date = payload.dueDate

    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.delete("/{task_id}")
def delete_task(
    task_id: str,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, str]:
    task = _assert_task_access(db.get(Task, task_id), current_user)

    db.delete(task)
    db.commit()
    return {"message": "Task deleted"}
