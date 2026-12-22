from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.models.meeting import Meeting
from app.models.task import Task
from app.schemas.task import TaskCreateRequest, TaskResponse, TaskUpdateRequest
from app.services.meeting_service import regenerate_meeting_report, serialize_task

router = APIRouter(tags=["tasks"])


@router.get("/tasks", response_model=list[TaskResponse])
def list_tasks(
    meeting_id: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    completed: bool | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    stmt = (
        select(Task)
        .options(selectinload(Task.meeting))
        .order_by(Task.created_at.desc())
    )
    if meeting_id:
        stmt = stmt.where(Task.meeting_id == meeting_id)
    if priority:
        stmt = stmt.where(Task.priority.ilike(priority))
    if completed is not None:
        stmt = stmt.where(Task.completed.is_(completed))
    rows = db.scalars(stmt).all()
    return [serialize_task(t) for t in rows]


@router.post(
    "/meetings/{meeting_id}/tasks",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_meeting_task(
    meeting_id: str,
    payload: TaskCreateRequest,
    db: Session = Depends(get_db),
) -> TaskResponse:
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == meeting_id)
    )
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )
    task = Task(
        id=f"t-{uuid4().hex[:10]}",
        meeting_id=meeting.id,
        title=payload.title.strip(),
        assignee=payload.assignee.strip() or "Unassigned",
        priority=payload.priority,
        due_date=payload.dueDate,
        completed=payload.completed,
    )
    meeting.tasks.append(task)
    if meeting.status == "Completed":
        meeting.summary_text = regenerate_meeting_report(meeting)
    db.commit()
    db.refresh(task)
    return serialize_task(task, meeting_title=meeting.title)


@router.patch("/tasks/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: str,
    payload: TaskUpdateRequest,
    db: Session = Depends(get_db),
) -> TaskResponse:
    task = db.scalar(
        select(Task).options(selectinload(Task.meeting)).where(Task.id == task_id)
    )
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Task not found"
        )
    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.assignee is not None:
        task.assignee = payload.assignee.strip() or "Unassigned"
    if payload.priority is not None:
        task.priority = payload.priority
    if payload.dueDate is not None:
        task.due_date = payload.dueDate
    if payload.completed is not None:
        task.completed = payload.completed

    if task.meeting and task.meeting.status == "Completed":
        task.meeting.summary_text = regenerate_meeting_report(task.meeting)

    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: str, db: Session = Depends(get_db)) -> None:
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Task not found"
        )
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == task.meeting_id)
    )
    db.delete(task)
    db.flush()
    if meeting and meeting.status == "Completed":
        meeting.summary_text = regenerate_meeting_report(meeting)
    db.commit()
