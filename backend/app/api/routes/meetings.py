import json
import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.core.config import IS_VERCEL, settings
from app.core.database import get_db
from app.core.storage import (
    delete_from_supabase_storage,
    download_from_supabase_storage,
    get_supabase_public_url,
    get_upload_dir,
    is_supabase_storage_configured,
    resolve_stored_file,
    upload_to_supabase_storage,
)
from app.models.meeting import Meeting, UserSettings
from app.models.task import Task
from app.models.user import User
from app.schemas.meeting import MeetingCreateRequest, MeetingUpdateRequest
from app.services.llm_extractor import analyze_meeting_media, build_plain_text_report
from app.services.stt_ai_service import STTApiError, is_stt_ai_configured
from app.services.translator import translate_meeting_payload_to_english

router = APIRouter(prefix="/meetings", tags=["meetings"])


def _assert_meeting_access(mtg: Meeting | None, current_user: User | None) -> Meeting:
    """Enforce strict ownership: private user meetings cannot be accessed without matching auth."""
    if not mtg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")
    if mtg.user_id is not None:
        if not current_user or mtg.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")
    return mtg


def _safe_loads(raw: str, default: Any) -> Any:
    try:
        return json.loads(raw)
    except Exception:
        return default


def _format_now_label() -> str:
    now = datetime.now()
    return now.strftime("%b %d, %Y • %I:%M %p")


def _format_short_date(iso_str: str) -> str:
    try:
        y, m, d = [int(x) for x in iso_str.split("-")]
        return date(y, m, d).strftime("%b %d, %Y")
    except Exception:
        return iso_str or "Upcoming"


def _offset_iso(days: int) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def serialize_task(task: Task) -> dict[str, Any]:
    return {
        "id": task.id,
        "meetingId": task.meeting_id,
        "title": task.title,
        "description": task.description,
        "assignee": task.assignee,
        "priority": task.priority,
        "status": task.status,
        "completed": task.status == "Completed" or task.completed,
        "dueIso": task.due_iso,
        "dueDate": task.due_date or _format_short_date(task.due_iso),
        "sourceQuote": task.source_quote,
        "sourceTime": task.source_time,
    }


def serialize_meeting(meeting: Meeting) -> dict[str, Any]:
    tasks_list = [serialize_task(t) for t in meeting.tasks]
    audio_url = (
        f"{settings.API_V1_PREFIX}/meetings/{meeting.id}/audio"
        if meeting.audio_filename
        else ""
    )
    return {
        "id": meeting.id,
        "title": meeting.title,
        "dateLabel": meeting.date_label,
        "createdAt": meeting.created_at.isoformat() if meeting.created_at else "",
        "scheduledIso": meeting.scheduled_iso,
        "reminderMinutes": meeting.reminder_minutes,
        "notified": meeting.notified,
        "sourceType": meeting.source_type,
        "format": meeting.format,
        "duration": meeting.duration,
        "durationSeconds": meeting.duration_seconds,
        "platform": meeting.platform,
        "participants": _safe_loads(meeting.participants_json, []),
        "agenda": meeting.agenda,
        "status": meeting.status,
        "audioFilename": meeting.audio_filename,
        "audioUrl": audio_url,
        "language": getattr(meeting, "language", "en") or "en",
        "languageLabel": getattr(meeting, "language_label", "English") or "English",
        "englishTranslation": _safe_loads(getattr(meeting, "english_translation_json", ""), None),
        "summary": meeting.summary,
        "summaryText": meeting.summary_text,
        "summaryPoints": _safe_loads(getattr(meeting, "summary_points_json", "[]"), []),
        "discussionPoints": _safe_loads(meeting.discussion_points_json, []),
        "decisions": _safe_loads(meeting.decisions_json, []),
        "aiSuggestedDecisions": _safe_loads(getattr(meeting, "ai_decisions_json", "[]"), []),
        "suggestedTasks": _safe_loads(getattr(meeting, "suggested_tasks_json", "[]"), []),
        "tasks": tasks_list,
        "transcript": _safe_loads(meeting.transcript_json, []),
    }


def _get_user_ai_prefs(db: Session, user_id: str | None) -> dict[str, Any]:
    key = user_id or "default"
    row = db.query(UserSettings).filter(UserSettings.user_id == key).first()
    if not row:
        return {
            "summaryLength": "detailed",
            "autoTaskExtraction": True,
            "speakerIdentification": True,
        }
    return {
        "summaryLength": "detailed",
        "autoTaskExtraction": True,
        "speakerIdentification": True,
        **_safe_loads(row.ai_json, {}),
    }


def _seed_initial_meetings_if_empty(db: Session, user: User | None) -> None:
    """Seed realistic starter meetings once so a fresh workspace has immediate live data."""
    uid = user.id if user else None
    query = db.query(Meeting)
    if uid:
        query = query.filter(Meeting.user_id == uid)
    if query.count() > 0:
        return

    owner_name = (user.full_name if user and user.full_name else "Abhinash")
    now = datetime.now(UTC)

    starter_specs = [
        {
            "title": "Project Discussion",
            "date_label": (now - timedelta(days=1)).strftime("%b %d, %Y • 10:30 AM"),
            "created_at": now - timedelta(days=1),
            "source_type": "Uploaded",
            "format": "MP4",
            "duration": "32:40",
            "duration_seconds": 1960,
            "platform": "Google Meet",
            "participants": [f"{owner_name} (Lead)", "Priya (Backend)", "Rahul (AI)"],
            "status": "Completed",
            "summary": "Finalized Clario AI end-to-end architecture connecting FastAPI, SQLite persistence, live recording, and structured task management across all dashboard views.",
            "discussionPoints": [
                {
                    "time": "00:45",
                    "seconds": 45,
                    "topic": "API & Database Integration",
                    "detail": "Connected Meetings, Tasks, Analytics, and Settings routes to SQLite.",
                },
                {
                    "time": "14:20",
                    "seconds": 860,
                    "topic": "Live Recording & Audio Playback",
                    "detail": "Configured backend media uploads and synchronized timestamp playback.",
                },
            ],
            "decisions": [
                {
                    "text": "Persist all meetings, tasks, and user preferences in SQLite with real-time analytics.",
                    "owner": owner_name,
                    "time": "10:15",
                    "seconds": 615,
                }
            ],
            "transcript": [
                {
                    "time": "00:15",
                    "seconds": 15,
                    "speaker": owner_name,
                    "text": "Let's finalize the backend API integration so every button on Clario runs on live database data.",
                },
                {
                    "time": "00:45",
                    "seconds": 45,
                    "speaker": "Priya",
                    "text": "Agreed — I'll expose meetings, tasks, analytics, and settings endpoints under /api/v1.",
                },
            ],
            "tasks": [
                {
                    "title": "Connect Login, Sign Up & Phone OTP to FastAPI",
                    "description": "Verify real JWT + HttpOnly cookie authentication across all pages.",
                    "assignee": owner_name,
                    "priority": "Urgent",
                    "status": "Completed",
                    "due_iso": _offset_iso(-1),
                },
                {
                    "title": "Verify live audio upload & playback streaming",
                    "description": "Upload a test audio/video file and confirm playback on Meeting Details.",
                    "assignee": "Priya",
                    "priority": "Urgent",
                    "status": "In Progress",
                    "due_iso": _offset_iso(0),
                },
                {
                    "title": "Rehearse 3-minute hackathon live demo",
                    "description": "Walk through live recording, AI summary generation, task updates, and PDF export.",
                    "assignee": "Rahul",
                    "priority": "Important",
                    "status": "Pending",
                    "due_iso": _offset_iso(1),
                },
            ],
        },
        {
            "title": "Team Sync",
            "date_label": (now - timedelta(days=2)).strftime("%b %d, %Y • 11:00 AM"),
            "created_at": now - timedelta(days=2),
            "source_type": "Recorded",
            "format": "MP3",
            "duration": "18:20",
            "duration_seconds": 1100,
            "platform": "Zoom Meeting",
            "participants": [f"{owner_name} (Lead)", "Sneha (UI/UX)"],
            "status": "Completed",
            "summary": "Reviewed monochrome black/white/gray theme across Dark and Light modes and verified Help Center documentation and Analytics PDF reports.",
            "discussionPoints": [
                {
                    "time": "01:10",
                    "seconds": 70,
                    "topic": "Dark & Light Theme Consistency",
                    "detail": "Verified smooth theme switching from Settings across all 9 pages.",
                }
            ],
            "decisions": [
                {
                    "text": "Maintain strict monochrome black, white, and gray styling across the entire app.",
                    "owner": "Sneha",
                    "time": "05:00",
                    "seconds": 300,
                }
            ],
            "transcript": [
                {
                    "time": "01:10",
                    "seconds": 70,
                    "speaker": "Sneha",
                    "text": "Both dark and light themes look super crisp across Intro, Auth, Home, Meetings, Tasks, and Analytics.",
                }
            ],
            "tasks": [
                {
                    "title": "Verify Dark/Light theme toggle across all 9 pages",
                    "description": "Confirm zero visual glitches in both modes.",
                    "assignee": "Sneha",
                    "priority": "Important",
                    "status": "Completed",
                    "due_iso": _offset_iso(-1),
                },
                {
                    "title": "Test Analytics PDF report download",
                    "description": "Export report for This Week, This Month, and This Year.",
                    "assignee": owner_name,
                    "priority": "Medium",
                    "status": "Pending",
                    "due_iso": _offset_iso(2),
                },
            ],
        },
        {
            "title": "Quarterly Review",
            "date_label": (now - timedelta(days=3)).strftime("%b %d, %Y • 03:00 PM"),
            "created_at": now - timedelta(days=3),
            "source_type": "Uploaded",
            "format": "WAV",
            "duration": "41:15",
            "duration_seconds": 2475,
            "platform": "Microsoft Teams",
            "participants": [owner_name, "Product Team"],
            "status": "Pending",
            "summary": "",
            "discussionPoints": [],
            "decisions": [],
            "transcript": [],
            "tasks": [
                {
                    "title": "Generate pending summary for Quarterly Review",
                    "description": "Run AI summarization and verify extracted decisions.",
                    "assignee": owner_name,
                    "priority": "Medium",
                    "status": "Pending",
                    "due_iso": _offset_iso(3),
                }
            ],
        },
        {
            "title": "Hackathon Final Demo Dry Run",
            "date_label": (now + timedelta(days=1)).strftime("%b %d, %Y • 09:00 AM"),
            "created_at": now,
            "scheduled_iso": (now + timedelta(days=1)).strftime("%Y-%m-%dT09:00"),
            "source_type": "Scheduled",
            "format": "LIVE",
            "duration": "Scheduled (30m)",
            "duration_seconds": 1800,
            "platform": "Google Meet",
            "participants": [owner_name, "Priya", "Rahul", "Sneha"],
            "agenda": "Run final end-to-end check of live recording, summarization, tasks, and analytics.",
            "status": "Upcoming",
            "summary": "",
            "discussionPoints": [],
            "decisions": [],
            "transcript": [],
            "tasks": [],
        },
    ]

    for spec in starter_specs:
        summary_text = ""
        if spec["status"] == "Completed":
            summary_text = build_plain_text_report(
                {
                    "title": spec["title"],
                    "dateLabel": spec["date_label"],
                    "sourceType": spec["source_type"],
                    "format": spec["format"],
                    "platform": spec["platform"],
                    "duration": spec["duration"],
                    "participants": spec["participants"],
                    "status": spec["status"],
                    "summary": spec["summary"],
                    "discussionPoints": spec["discussionPoints"],
                    "decisions": spec["decisions"],
                    "tasks": [
                        {
                            "title": t["title"],
                            "assignee": t["assignee"],
                            "priority": t["priority"],
                            "status": t["status"],
                            "dueDate": _format_short_date(t["due_iso"]),
                        }
                        for t in spec["tasks"]
                    ],
                    "transcript": spec["transcript"],
                }
            )

        mtg = Meeting(
            user_id=uid,
            title=spec["title"],
            date_label=spec["date_label"],
            created_at=spec["created_at"],
            scheduled_iso=spec.get("scheduled_iso", ""),
            source_type=spec["source_type"],
            format=spec["format"],
            duration=spec["duration"],
            duration_seconds=spec["duration_seconds"],
            platform=spec["platform"],
            participants_json=json.dumps(spec["participants"]),
            agenda=spec.get("agenda", ""),
            status=spec["status"],
            summary=spec["summary"],
            summary_text=summary_text,
            discussion_points_json=json.dumps(spec["discussionPoints"]),
            decisions_json=json.dumps(spec["decisions"]),
            transcript_json=json.dumps(spec["transcript"]),
        )
        db.add(mtg)
        db.flush()

        for t in spec["tasks"]:
            db.add(
                Task(
                    meeting_id=mtg.id,
                    user_id=uid,
                    title=t["title"],
                    description=t["description"],
                    assignee=t["assignee"],
                    priority=t["priority"],
                    status=t["status"],
                    completed=t["status"] == "Completed",
                    due_iso=t["due_iso"],
                    due_date=_format_short_date(t["due_iso"]),
                )
            )

    db.commit()


@router.get("")
def list_meetings(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> list[dict[str, Any]]:
    query = db.query(Meeting)
    if current_user:
        query = query.filter(Meeting.user_id == current_user.id)
    else:
        query = query.filter(Meeting.user_id.is_(None))
    if status_filter and status_filter.lower() != "all":
        query = query.filter(Meeting.status.ilike(status_filter))

    meetings = query.order_by(Meeting.created_at.desc()).all()
    serialized = [serialize_meeting(m) for m in meetings]

    if q and q.strip():
        needle = q.strip().lower()
        serialized = [
            m
            for m in serialized
            if needle in m["title"].lower()
            or needle in m["summary"].lower()
            or needle in m["status"].lower()
            or needle in m["platform"].lower()
            or any(needle in t["title"].lower() for t in m["tasks"])
        ]
    return serialized


@router.get("/stt-status")
def get_stt_status() -> dict[str, Any]:
    """Report active transcription engine status without ever exposing API keys."""
    if is_stt_ai_configured():
        return {
            "sttAiConfigured": True,
            "cloudSttConfigured": True,
            "model": settings.STT_MODEL,
            "provider": "STT.ai (Whisper Large V3 Turbo)",
        }
    if (settings.GEMINI_API_KEY or "").strip():
        return {
            "sttAiConfigured": False,
            "cloudSttConfigured": True,
            "model": settings.GEMINI_MODEL,
            "provider": f"Google Gemini ({settings.GEMINI_MODEL})",
        }
    if (settings.GROQ_API_KEY or "").strip():
        return {
            "sttAiConfigured": False,
            "cloudSttConfigured": True,
            "model": settings.GROQ_WHISPER_MODEL,
            "provider": f"Groq Cloud ({settings.GROQ_WHISPER_MODEL})",
        }
    if (settings.OPENAI_API_KEY or "").strip():
        return {
            "sttAiConfigured": False,
            "cloudSttConfigured": True,
            "model": settings.OPENAI_WHISPER_MODEL,
            "provider": f"OpenAI Cloud ({settings.OPENAI_WHISPER_MODEL})",
        }
    return {
        "sttAiConfigured": False,
        "cloudSttConfigured": False,
        "model": settings.STT_MODEL if IS_VERCEL else settings.WHISPER_MODEL,
        "provider": "Browser Live Captions & Transcript NLP" if IS_VERCEL else "Local Offline Whisper",
    }


@router.post("/preview-summarize")
async def preview_summarize_meeting(
    file: UploadFile = File(...),
    title: str = Form(default=""),
    source_type: str = Form(default="Uploaded"),
    platform: str = Form(default="Clario Workspace"),
    duration: str = Form(default="00:00"),
    duration_seconds: int = Form(default=0),
    live_transcript: str = Form(default=""),
    language: str = Form(default="auto"),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    """Upload/save real media file and transcribe/summarize in spoken language (EN/TE/HI/Mixed) with multi-speaker labels."""
    upload_dir = get_upload_dir(settings.UPLOAD_DIR)

    original_name = file.filename or "recording.webm"
    safe_base = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(original_name).name)
    stored_name = f"{uuid4().hex}_{safe_base}"
    dest_path = upload_dir / stored_name

    content = await file.read()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded audio file is empty. Please select a valid MP3, WAV, or M4A recording.",
        )
    dest_path.write_bytes(content)
    if is_supabase_storage_configured():
        await upload_to_supabase_storage(
            f"meetings/{stored_name}",
            content,
            content_type=file.content_type,
        )

    ext = Path(original_name).suffix.lstrip(".").upper() or "WEBM"
    clean_title = (
        title.strip()
        or Path(original_name).stem.replace("_", " ").replace("-", " ").strip()
        or "Recorded Meeting"
    )
    owner_name = (
        current_user.full_name.strip()
        if current_user and current_user.full_name and current_user.full_name.strip()
        else (current_user.email.split("@")[0] if current_user and current_user.email else "Host")
    )

    ai_prefs = _get_user_ai_prefs(db, current_user.id if current_user else None)
    try:
        extracted = await analyze_meeting_media(
            title=clean_title,
            file_name=original_name,
            file_path=dest_path,
            ai_prefs=ai_prefs,
            live_transcript=live_transcript.strip() or None,
            owner_name=owner_name,
            duration_label=duration,
            file_size_bytes=len(content),
            language=(language or "auto").strip().lower(),
        )
    except STTApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    safe_dur_secs = (
        int(extracted["detectedDurationSeconds"])
        if extracted.get("detectedDurationSeconds")
        else (max(1, int(duration_seconds or 0)) if duration_seconds else 60)
    )
    safe_dur_label = (
        str(extracted["detectedDurationLabel"])
        if extracted.get("detectedDurationLabel")
        else (duration if (duration and duration != "00:00") else "01:00")
    )
    date_label = _format_now_label()
    preview_payload = {
        "title": clean_title,
        "dateLabel": date_label,
        "sourceType": source_type,
        "format": ext,
        "duration": safe_dur_label,
        "durationSeconds": safe_dur_secs,
        "platform": platform,
        "participants": extracted.get("participants") or [owner_name],
        "status": "Completed",
        "audioFilename": stored_name,
        "language": extracted.get("language", "en"),
        "languageLabel": extracted.get("languageLabel", "English"),
        "transcriptionEngine": extracted.get("engine", "stt.ai"),
        "summary": extracted.get("summary", ""),
        "summaryPoints": extracted.get("summaryPoints", []),
        "discussionPoints": extracted.get("discussionPoints", []),
        "decisions": extracted.get("decisions", []),
        "aiSuggestedDecisions": extracted.get("aiSuggestedDecisions", []),
        "suggestedTasks": extracted.get("suggestedTasks", []),
        "tasks": extracted.get("tasks", []),
        "transcript": extracted.get("transcript", []),
    }
    preview_payload["summaryText"] = build_plain_text_report(preview_payload)
    return preview_payload


@router.post("/upload-pending", status_code=status.HTTP_201_CREATED)
async def upload_pending_meeting(
    file: UploadFile = File(...),
    title: str = Form(default=""),
    source_type: str = Form(default="Uploaded"),
    platform: str = Form(default="Clario Workspace"),
    duration: str = Form(default="Pending"),
    duration_seconds: int = Form(default=0),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    """Save an uploaded/recorded file directly as Pending for later summarization."""
    upload_dir = get_upload_dir(settings.UPLOAD_DIR)
    original_name = file.filename or "recording.webm"
    safe_base = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(original_name).name)
    stored_name = f"{uuid4().hex}_{safe_base}"
    raw_bytes = await file.read()
    (upload_dir / stored_name).write_bytes(raw_bytes)
    if is_supabase_storage_configured():
        await upload_to_supabase_storage(
            f"meetings/{stored_name}",
            raw_bytes,
            content_type=file.content_type,
        )

    ext = Path(original_name).suffix.lstrip(".").upper() or "FILE"
    clean_title = (
        title.strip()
        or Path(original_name).stem.replace("_", " ").replace("-", " ").strip()
        or "Pending Meeting"
    )
    owner_name = (
        current_user.full_name.strip()
        if current_user and current_user.full_name and current_user.full_name.strip()
        else (current_user.email.split("@")[0] if current_user and current_user.email else "Host")
    )

    mtg = Meeting(
        user_id=current_user.id if current_user else None,
        title=clean_title,
        date_label=_format_now_label(),
        source_type=source_type,
        format=ext,
        duration=duration or "Pending",
        duration_seconds=max(1, int(duration_seconds or 0)) if duration_seconds else 60,
        platform=platform,
        participants_json=json.dumps([owner_name]),
        status="Pending",
        audio_filename=stored_name,
    )
    db.add(mtg)
    db.commit()
    db.refresh(mtg)
    return serialize_meeting(mtg)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_meeting(
    payload: MeetingCreateRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    if payload.status == "Upcoming" and payload.scheduledIso:
        try:
            sched_dt = datetime.fromisoformat(payload.scheduledIso)
            if sched_dt.tzinfo is not None:
                now_cmp = datetime.now(sched_dt.tzinfo)
            else:
                now_cmp = datetime.now()
            if sched_dt <= now_cmp:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Scheduled meeting date and time must be in the future.",
                )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid scheduled date/time format.",
            ) from exc

    uid = current_user.id if current_user else None
    date_label = payload.dateLabel or _format_now_label()
    summary_text = payload.summaryText
    if payload.status == "Completed" and not summary_text:
        summary_text = build_plain_text_report(payload.model_dump())

    owner_name = (
        current_user.full_name.strip()
        if current_user and current_user.full_name and current_user.full_name.strip()
        else (current_user.email.split("@")[0] if current_user and current_user.email else "Host")
    )

    mtg = Meeting(
        user_id=uid,
        title=payload.title.strip(),
        date_label=date_label,
        source_type=payload.sourceType,
        format=payload.format,
        duration=payload.duration,
        duration_seconds=payload.durationSeconds,
        platform=payload.platform,
        participants_json=json.dumps(payload.participants or [owner_name]),
        agenda=payload.agenda,
        scheduled_iso=payload.scheduledIso,
        reminder_minutes=payload.reminderMinutes,
        status=payload.status,
        audio_filename=payload.audioFilename,
        language=payload.language or "en",
        language_label=payload.languageLabel or "English",
        summary=payload.summary,
        summary_text=summary_text,
        summary_points_json=json.dumps(payload.summaryPoints),
        discussion_points_json=json.dumps(payload.discussionPoints),
        decisions_json=json.dumps(payload.decisions),
        ai_decisions_json=json.dumps(payload.aiSuggestedDecisions),
        suggested_tasks_json=json.dumps(payload.suggestedTasks),
        transcript_json=json.dumps(payload.transcript),
    )
    db.add(mtg)
    db.flush()

    for t in payload.tasks:
        st = t.status if t.status in ("Pending", "In Progress", "Completed") else "Pending"
        due_iso = t.dueIso or _offset_iso(2)
        db.add(
            Task(
                meeting_id=mtg.id,
                user_id=uid,
                title=t.title.strip(),
                description=t.description,
                assignee=t.assignee or "Unassigned",
                priority=t.priority or "Medium",
                status=st,
                completed=st == "Completed" or bool(t.completed),
                due_iso=due_iso,
                due_date=t.dueDate or _format_short_date(due_iso),
                source_quote=t.sourceQuote,
                source_time=t.sourceTime,
            )
        )

    db.commit()
    db.refresh(mtg)
    return serialize_meeting(mtg)


@router.get("/{meeting_id}")
def get_meeting(
    meeting_id: str,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)
    return serialize_meeting(mtg)


@router.patch("/{meeting_id}")
def update_meeting(
    meeting_id: str,
    payload: MeetingUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)

    if payload.title is not None:
        cleaned_title = payload.title.strip()
        if not cleaned_title:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Meeting name cannot be empty.",
            )
        mtg.title = cleaned_title[:255]
    if payload.summary is not None:
        mtg.summary = payload.summary
    if payload.summaryPoints is not None:
        mtg.summary_points_json = json.dumps(payload.summaryPoints)
    if payload.discussionPoints is not None:
        mtg.discussion_points_json = json.dumps(payload.discussionPoints)
    if payload.decisions is not None:
        mtg.decisions_json = json.dumps(payload.decisions)
    if payload.aiSuggestedDecisions is not None:
        mtg.ai_decisions_json = json.dumps(payload.aiSuggestedDecisions)
    if payload.suggestedTasks is not None:
        mtg.suggested_tasks_json = json.dumps(payload.suggestedTasks)
    if payload.summaryText is not None:
        mtg.summary_text = payload.summaryText
    if payload.status is not None:
        mtg.status = payload.status
    if payload.notified is not None:
        mtg.notified = payload.notified
    if payload.agenda is not None:
        mtg.agenda = payload.agenda
    if payload.participants is not None:
        mtg.participants_json = json.dumps(payload.participants)

    # Refresh formatted report whenever title, summary, or decisions change
    if (
        payload.title is not None
        or payload.summary is not None
        or payload.decisions is not None
    ) and payload.summaryText is None:
        mtg.summary_text = build_plain_text_report(serialize_meeting(mtg))

    db.commit()
    db.refresh(mtg)
    return serialize_meeting(mtg)


@router.post("/{meeting_id}/summarize")
async def summarize_existing_meeting(
    meeting_id: str,
    language: str = Query(default="auto"),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)

    file_path = (
        resolve_stored_file(mtg.audio_filename, settings.UPLOAD_DIR)
        if mtg.audio_filename
        else None
    )
    if (not file_path or not file_path.exists()) and mtg.audio_filename and is_supabase_storage_configured():
        safe_name = Path(mtg.audio_filename).name
        dest_path = get_upload_dir(settings.UPLOAD_DIR) / safe_name
        file_path = await download_from_supabase_storage(f"meetings/{safe_name}", dest_path)
    owner_name = (
        current_user.full_name.strip()
        if current_user and current_user.full_name and current_user.full_name.strip()
        else "Host"
    )
    ai_prefs = _get_user_ai_prefs(db, current_user.id if current_user else mtg.user_id)
    try:
        extracted = await analyze_meeting_media(
            title=mtg.title,
            file_name=mtg.audio_filename or f"{mtg.title}.{mtg.format.lower()}",
            file_path=file_path,
            ai_prefs=ai_prefs,
            owner_name=owner_name,
            duration_label=mtg.duration,
            file_size_bytes=file_path.stat().st_size if file_path and file_path.exists() else 0,
            language=(language or "auto").strip().lower(),
        )
    except STTApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    mtg.status = "Completed"
    if extracted.get("detectedDurationSeconds"):
        mtg.duration_seconds = int(extracted["detectedDurationSeconds"])
    if extracted.get("detectedDurationLabel"):
        mtg.duration = str(extracted["detectedDurationLabel"])
    mtg.language = extracted.get("language", "en")
    mtg.language_label = extracted.get("languageLabel", "English")
    mtg.english_translation_json = ""
    mtg.summary = extracted.get("summary", "")
    mtg.participants_json = json.dumps(extracted.get("participants") or [owner_name])
    mtg.summary_points_json = json.dumps(extracted.get("summaryPoints", []))
    mtg.discussion_points_json = json.dumps(extracted.get("discussionPoints", []))
    mtg.ai_decisions_json = json.dumps(extracted.get("aiSuggestedDecisions", []))
    mtg.suggested_tasks_json = json.dumps(extracted.get("suggestedTasks", []))
    mtg.transcript_json = json.dumps(extracted.get("transcript", []))

    db.flush()
    db.refresh(mtg)
    mtg.summary_text = build_plain_text_report(serialize_meeting(mtg))
    db.commit()
    db.refresh(mtg)
    return serialize_meeting(mtg)


@router.post("/{meeting_id}/translate")
async def translate_meeting_to_english(
    meeting_id: str,
    force: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    """Translate meeting summary, summaryPoints, discussionPoints, decisions, suggestedTasks & transcript into English."""
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)

    if not force and getattr(mtg, "english_translation_json", ""):
        cached = _safe_loads(mtg.english_translation_json, None)
        if isinstance(cached, dict) and cached.get("summary"):
            return serialize_meeting(mtg)

    serialized = serialize_meeting(mtg)
    translated = await translate_meeting_payload_to_english(serialized)
    mtg.english_translation_json = json.dumps(translated, ensure_ascii=False)
    db.commit()
    db.refresh(mtg)
    return serialize_meeting(mtg)


@router.get("/{meeting_id}/audio", response_model=None)
def stream_meeting_audio(
    meeting_id: str,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> FileResponse | RedirectResponse:
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)
    if not mtg.audio_filename:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found")
    file_path = resolve_stored_file(mtg.audio_filename, settings.UPLOAD_DIR)
    if file_path and file_path.exists():
        return FileResponse(path=str(file_path), filename=mtg.audio_filename)
    if is_supabase_storage_configured():
        return RedirectResponse(
            url=get_supabase_public_url(f"meetings/{Path(mtg.audio_filename).name}"),
            status_code=status.HTTP_302_FOUND,
        )
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored media file missing")


@router.delete("/{meeting_id}")
async def delete_meeting(
    meeting_id: str,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, str]:
    mtg = _assert_meeting_access(db.get(Meeting, meeting_id), current_user)

    if mtg.audio_filename:
        file_path = resolve_stored_file(mtg.audio_filename, settings.UPLOAD_DIR)
        if file_path and file_path.exists():
            try:
                file_path.unlink()
            except OSError:
                pass
        if is_supabase_storage_configured():
            await delete_from_supabase_storage(f"meetings/{Path(mtg.audio_filename).name}")

    db.delete(mtg)
    db.commit()
    return {"message": "Meeting deleted"}
