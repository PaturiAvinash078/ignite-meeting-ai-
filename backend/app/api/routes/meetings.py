import json
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, PlainTextResponse, JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.database import get_db
from app.models.meeting import Meeting
from app.models.task import Task
from app.schemas.meeting import MeetingCreateRequest, MeetingResponse, MeetingUpdateRequest
from app.services.meeting_processor import process_meeting_content
from app.services.meeting_service import (
    export_meeting_as_csv,
    export_meeting_as_ics,
    export_meeting_as_markdown,
    format_now_label,
    regenerate_meeting_report,
    serialize_meeting,
)

router = APIRouter(prefix="/meetings", tags=["meetings"])

ALLOWED_EXTENSIONS = {"mp3", "wav", "m4a", "ogg", "mp4", "mov", "webm", "vtt", "srt", "txt"}


def _upload_dir() -> Path:
    path = Path(settings.UPLOAD_DIR)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[3] / settings.UPLOAD_DIR
    path.mkdir(parents=True, exist_ok=True)
    return path


def _safe_ext(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def _safe_download_slug(title: str) -> str:
    slug = "".join(ch.lower() if ch.isalnum() else "-" for ch in title).strip("-")
    while "--" in slug:
        slug = slug.replace("--", "-")
    return slug or "meeting-summary"


@router.get("", response_model=list[MeetingResponse])
def list_meetings(
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[MeetingResponse]:
    stmt = (
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .order_by(Meeting.created_at.desc())
    )
    rows = db.scalars(stmt).all()

    if status_filter and status_filter.lower() != "all":
        sf = status_filter.lower()
        if sf == "recent":
            rows = [m for m in rows if m.status.lower() != "upcoming"][:5]
        else:
            rows = [m for m in rows if m.status.lower() == sf]

    if q and q.strip():
        needle = q.strip().lower()
        rows = [
            m
            for m in rows
            if needle in m.title.lower()
            or needle in m.status.lower()
            or needle in (m.summary or "").lower()
            or needle in (m.platform or "").lower()
            or any(needle in t.title.lower() for t in m.tasks)
        ]

    return [serialize_meeting(m) for m in rows]


@router.post("", response_model=MeetingResponse, status_code=status.HTTP_201_CREATED)
def create_meeting(
    payload: MeetingCreateRequest,
    db: Session = Depends(get_db),
) -> MeetingResponse:
    meeting_id = payload.id or f"mtg-{uuid4().hex[:12]}"
    existing = db.get(Meeting, meeting_id)
    if existing:
        meeting_id = f"mtg-{uuid4().hex[:12]}"

    meeting = Meeting(
        id=meeting_id,
        title=payload.title.strip(),
        date_label=payload.dateLabel or format_now_label(),
        scheduled_iso=payload.scheduledIso,
        reminder_minutes=payload.reminderMinutes,
        source_type=payload.sourceType,
        format=payload.format.upper(),
        duration=payload.duration,
        duration_seconds=payload.durationSeconds,
        platform=payload.platform,
        agenda=payload.agenda,
        status=payload.status,
        summary=payload.summary,
        summary_text=payload.summaryText,
        participants_json=json.dumps(payload.participants),
        discussion_points_json=json.dumps(payload.discussionPoints),
        decisions_json=json.dumps(payload.decisions),
        transcript_json=json.dumps(payload.transcript),
        notified=payload.notified,
    )
    for t in payload.tasks:
        meeting.tasks.append(
            Task(
                id=t.id or f"t-{uuid4().hex[:10]}",
                meeting_id=meeting.id,
                title=t.title.strip(),
                assignee=t.assignee,
                priority=t.priority,
                due_date=t.dueDate,
                completed=t.completed,
            )
        )
    if meeting.status == "Completed" and not meeting.summary_text:
        meeting.summary_text = regenerate_meeting_report(meeting)

    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return serialize_meeting(meeting)


@router.post("/summarize", response_model=MeetingResponse)
async def summarize_uploaded_meeting(
    file: UploadFile = File(...),
    title: str = Form(default=""),
    source_type: str = Form(default="Uploaded"),
    platform: str = Form(default="Clario Workspace"),
    duration: str = Form(default=""),
    save: bool = Form(default=False),
    db: Session = Depends(get_db),
) -> MeetingResponse:
    original_name = file.filename or "recording.txt"
    ext = _safe_ext(original_name)
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file format (.{ext}). Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS)).upper()}",
        )

    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File exceeds the 200 MB upload limit.",
        )

    stored_name = f"{uuid4().hex}.{ext}"
    file_path = _upload_dir() / stored_name
    file_path.write_bytes(content)

    resolved_title = (
        title.strip()
        or Path(original_name).stem.replace("_", " ").replace("-", " ").strip()
        or "Untitled Meeting"
    )
    date_label = format_now_label()

    processed = process_meeting_content(
        title=resolved_title,
        file_name=original_name,
        file_format=ext,
        source_type=source_type,
        platform=platform,
        date_label=date_label,
        file_path=file_path,
        file_size_bytes=len(content),
        duration_override=duration or None,
    )

    meeting = Meeting(
        id=f"mtg-{uuid4().hex[:12]}",
        title=resolved_title,
        date_label=date_label,
        source_type=source_type,
        format=ext.upper(),
        duration=processed["duration"],
        duration_seconds=processed["durationSeconds"],
        platform=platform,
        status="Completed",
        summary=processed["summary"],
        summary_text=processed["summaryText"],
        participants_json=json.dumps(processed["participants"]),
        discussion_points_json=json.dumps(processed["discussionPoints"]),
        decisions_json=json.dumps(processed["decisions"]),
        transcript_json=json.dumps(processed["transcript"]),
        audio_filename=stored_name,
        audio_content_type=file.content_type or "application/octet-stream",
        original_filename=original_name,
    )
    for t in processed["tasks"]:
        meeting.tasks.append(
            Task(
                id=f"t-{uuid4().hex[:10]}",
                meeting_id=meeting.id,
                title=t["title"],
                assignee=t["assignee"],
                priority=t["priority"],
                due_date=t["dueDate"],
                completed=bool(t.get("completed", False)),
            )
        )

    if save:
        db.add(meeting)
        db.commit()
        db.refresh(meeting)
        return serialize_meeting(meeting, processor_mode=processed["processorMode"])

    # Persist draft immediately so audio playback works if user confirms;
    # frontend can PATCH edits or DELETE if cancelled.
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return serialize_meeting(meeting, processor_mode=processed["processorMode"])


@router.get("/{meeting_id}", response_model=MeetingResponse)
def get_meeting(meeting_id: str, db: Session = Depends(get_db)) -> MeetingResponse:
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == meeting_id)
    )
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )
    return serialize_meeting(meeting)


@router.patch("/{meeting_id}", response_model=MeetingResponse)
def update_meeting(
    meeting_id: str,
    payload: MeetingUpdateRequest,
    db: Session = Depends(get_db),
) -> MeetingResponse:
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == meeting_id)
    )
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )

    if payload.title is not None:
        meeting.title = payload.title.strip()
    if payload.dateLabel is not None:
        meeting.date_label = payload.dateLabel
    if payload.scheduledIso is not None:
        meeting.scheduled_iso = payload.scheduledIso
    if payload.reminderMinutes is not None:
        meeting.reminder_minutes = payload.reminderMinutes
    if payload.sourceType is not None:
        meeting.source_type = payload.sourceType
    if payload.format is not None:
        meeting.format = payload.format.upper()
    if payload.duration is not None:
        meeting.duration = payload.duration
    if payload.durationSeconds is not None:
        meeting.duration_seconds = payload.durationSeconds
    if payload.platform is not None:
        meeting.platform = payload.platform
    if payload.participants is not None:
        meeting.participants_json = json.dumps(payload.participants)
    if payload.agenda is not None:
        meeting.agenda = payload.agenda
    if payload.status is not None:
        meeting.status = payload.status
    if payload.summary is not None:
        meeting.summary = payload.summary
    if payload.discussionPoints is not None:
        meeting.discussion_points_json = json.dumps(payload.discussionPoints)
    if payload.decisions is not None:
        meeting.decisions_json = json.dumps(payload.decisions)
    if payload.transcript is not None:
        meeting.transcript_json = json.dumps(payload.transcript)
    if payload.notified is not None:
        meeting.notified = payload.notified

    if payload.summaryText is not None:
        meeting.summary_text = payload.summaryText
    elif meeting.status == "Completed":
        meeting.summary_text = regenerate_meeting_report(meeting)

    db.commit()
    db.refresh(meeting)
    return serialize_meeting(meeting)


@router.post("/{meeting_id}/summarize", response_model=MeetingResponse)
def summarize_existing_meeting(
    meeting_id: str,
    db: Session = Depends(get_db),
) -> MeetingResponse:
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == meeting_id)
    )
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )

    file_path = None
    file_size = 0
    if meeting.audio_filename:
        candidate = _upload_dir() / meeting.audio_filename
        if candidate.exists():
            file_path = candidate
            file_size = candidate.stat().st_size

    processed = process_meeting_content(
        title=meeting.title,
        file_name=meeting.original_filename or f"{meeting.title}.{meeting.format.lower()}",
        file_format=meeting.format,
        source_type=meeting.source_type,
        platform=meeting.platform,
        date_label=meeting.date_label,
        file_path=file_path,
        file_size_bytes=file_size,
        duration_override=meeting.duration,
        duration_seconds_override=meeting.duration_seconds,
    )

    meeting.status = "Completed"
    meeting.summary = processed["summary"]
    meeting.summary_text = processed["summaryText"]
    meeting.participants_json = json.dumps(processed["participants"])
    meeting.discussion_points_json = json.dumps(processed["discussionPoints"])
    meeting.decisions_json = json.dumps(processed["decisions"])
    meeting.transcript_json = json.dumps(processed["transcript"])

    if not meeting.tasks:
        for t in processed["tasks"]:
            meeting.tasks.append(
                Task(
                    id=f"t-{uuid4().hex[:10]}",
                    meeting_id=meeting.id,
                    title=t["title"],
                    assignee=t["assignee"],
                    priority=t["priority"],
                    due_date=t["dueDate"],
                    completed=False,
                )
            )

    db.commit()
    db.refresh(meeting)
    return serialize_meeting(meeting, processor_mode=processed["processorMode"])


@router.get("/{meeting_id}/audio")
def stream_meeting_audio(meeting_id: str, db: Session = Depends(get_db)):
    meeting = db.get(Meeting, meeting_id)
    if not meeting or not meeting.audio_filename:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No media file stored for this meeting",
        )
    file_path = (_upload_dir() / meeting.audio_filename).resolve()
    uploads_root = _upload_dir().resolve()
    if uploads_root not in file_path.parents or not file_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored media file not found on disk",
        )
    return FileResponse(
        path=file_path,
        media_type=meeting.audio_content_type or "application/octet-stream",
        filename=meeting.original_filename or meeting.audio_filename,
    )


@router.get("/{meeting_id}/export")
def export_meeting(
    meeting_id: str,
    fmt: str = Query(default="txt", pattern="^(txt|md|json|csv|ics)$"),
    db: Session = Depends(get_db),
):
    meeting = db.scalar(
        select(Meeting)
        .options(selectinload(Meeting.tasks))
        .where(Meeting.id == meeting_id)
    )
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )

    slug = _safe_download_slug(meeting.title)
    if fmt == "json":
        return JSONResponse(
            content=serialize_meeting(meeting).model_dump(),
            headers={"Content-Disposition": f'attachment; filename="{slug}.json"'},
        )
    if fmt == "md":
        return PlainTextResponse(
            content=export_meeting_as_markdown(meeting),
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{slug}.md"'},
        )
    if fmt == "csv":
        return PlainTextResponse(
            content=export_meeting_as_csv(meeting),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{slug}-tasks.csv"'},
        )
    if fmt == "ics":
        return PlainTextResponse(
            content=export_meeting_as_ics(meeting),
            media_type="text/calendar; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{slug}.ics"'},
        )
    report = meeting.summary_text or regenerate_meeting_report(meeting)
    return PlainTextResponse(
        content=report,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{slug}.txt"'},
    )


@router.delete("/{meeting_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meeting(meeting_id: str, db: Session = Depends(get_db)) -> None:
    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found"
        )
    if meeting.audio_filename:
        candidate = (_upload_dir() / meeting.audio_filename).resolve()
        if _upload_dir().resolve() in candidate.parents and candidate.exists():
            candidate.unlink(missing_ok=True)
    db.delete(meeting)
    db.commit()
