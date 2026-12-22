import csv
import io
import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.meeting import Meeting
from app.models.task import Task
from app.schemas.analytics import OverviewAnalyticsResponse
from app.schemas.meeting import MeetingResponse, TaskItem
from app.schemas.task import TaskResponse
from app.services.meeting_processor import build_plain_text_report


def format_now_label() -> str:
    now = datetime.now()
    return f"{now.strftime('%b')} {now.day}, {now.year} • {now.strftime('%I:%M %p')}"


def _safe_json_loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def serialize_task(task: Task, meeting_title: str = "") -> TaskResponse:
    return TaskResponse(
        id=task.id,
        meetingId=task.meeting_id,
        meetingTitle=meeting_title or (task.meeting.title if task.meeting else ""),
        title=task.title,
        assignee=task.assignee,
        priority=task.priority,
        dueDate=task.due_date,
        completed=task.completed,
    )


def serialize_meeting(meeting: Meeting, processor_mode: str = "database") -> MeetingResponse:
    participants = _safe_json_loads(meeting.participants_json, [])
    discussion_points = _safe_json_loads(meeting.discussion_points_json, [])
    decisions = _safe_json_loads(meeting.decisions_json, [])
    transcript = _safe_json_loads(meeting.transcript_json, [])
    task_items = [
        TaskItem(
            id=t.id,
            meetingId=t.meeting_id,
            title=t.title,
            assignee=t.assignee,
            priority=t.priority,
            dueDate=t.due_date,
            completed=t.completed,
        )
        for t in meeting.tasks
    ]

    summary_text = meeting.summary_text
    if meeting.status == "Completed" and not summary_text:
        summary_text = build_plain_text_report(
            title=meeting.title,
            date_label=meeting.date_label,
            source_type=meeting.source_type,
            fmt=meeting.format,
            platform=meeting.platform,
            duration=meeting.duration,
            participants=participants,
            status=meeting.status,
            summary=meeting.summary,
            discussion_points=discussion_points,
            decisions=decisions,
            tasks=[t.model_dump() for t in task_items],
            transcript=transcript,
        )

    audio_url = f"/api/v1/meetings/{meeting.id}/audio" if meeting.audio_filename else None

    return MeetingResponse(
        id=meeting.id,
        title=meeting.title,
        dateLabel=meeting.date_label,
        createdAt=meeting.created_at.isoformat() if meeting.created_at else datetime.now(UTC).isoformat(),
        scheduledIso=meeting.scheduled_iso,
        reminderMinutes=meeting.reminder_minutes,
        sourceType=meeting.source_type,
        format=meeting.format,
        duration=meeting.duration,
        durationSeconds=meeting.duration_seconds,
        platform=meeting.platform,
        participants=participants,
        agenda=meeting.agenda,
        status=meeting.status,
        summary=meeting.summary,
        summary_text=summary_text,
        summaryText=summary_text,
        discussionPoints=discussion_points,
        decisions=decisions,
        tasks=task_items,
        transcript=transcript,
        audioUrl=audio_url,
        originalFilename=meeting.original_filename,
        notified=meeting.notified,
        processorMode=processor_mode,
    )


def regenerate_meeting_report(meeting: Meeting) -> str:
    return build_plain_text_report(
        title=meeting.title,
        date_label=meeting.date_label,
        source_type=meeting.source_type,
        fmt=meeting.format,
        platform=meeting.platform,
        duration=meeting.duration,
        participants=_safe_json_loads(meeting.participants_json, []),
        status=meeting.status,
        summary=meeting.summary,
        discussion_points=_safe_json_loads(meeting.discussion_points_json, []),
        decisions=_safe_json_loads(meeting.decisions_json, []),
        tasks=[
            {
                "title": t.title,
                "assignee": t.assignee,
                "priority": t.priority,
                "dueDate": t.due_date,
                "completed": t.completed,
            }
            for t in meeting.tasks
        ],
        transcript=_safe_json_loads(meeting.transcript_json, []),
    )


def compute_overview_analytics(db: Session) -> OverviewAnalyticsResponse:
    meetings = db.scalars(select(Meeting)).all()
    tasks = db.scalars(select(Task)).all()

    return OverviewAnalyticsResponse(
        total_meetings=len(meetings),
        recorded_count=sum(1 for m in meetings if m.source_type == "Recorded"),
        uploaded_count=sum(1 for m in meetings if m.source_type == "Uploaded"),
        upcoming_count=sum(1 for m in meetings if m.status == "Upcoming"),
        completed_count=sum(1 for m in meetings if m.status == "Completed"),
        pending_count=sum(1 for m in meetings if m.status == "Pending"),
        total_tasks=len(tasks),
        completed_tasks=sum(1 for t in tasks if t.completed),
        urgent_or_important_tasks=sum(
            1
            for t in tasks
            if not t.completed and t.priority in {"Urgent", "Important"}
        ),
    )


def export_meeting_as_markdown(meeting: Meeting) -> str:
    participants = _safe_json_loads(meeting.participants_json, [])
    points = _safe_json_loads(meeting.discussion_points_json, [])
    decisions = _safe_json_loads(meeting.decisions_json, [])
    transcript = _safe_json_loads(meeting.transcript_json, [])

    lines = [
        f"# {meeting.title}",
        "",
        f"- **Date & Time:** {meeting.date_label}",
        f"- **Source:** {meeting.source_type} ({meeting.format})",
        f"- **Platform:** {meeting.platform}",
        f"- **Duration:** {meeting.duration}",
        f"- **Participants:** {', '.join(participants) if participants else 'Team'}",
        f"- **Status:** {meeting.status}",
        "",
        "## 1. AI Summary",
        meeting.summary or "Pending summary generation.",
        "",
        "## 2. Key Discussion Points",
        *[f"- `[{p.get('time', '00:00')}]` **{p.get('topic', '')}**: {p.get('detail', '')}" for p in points],
        "",
        "## 3. Key Decisions",
        *[f"- `[{d.get('time', '00:00')}]` {d.get('text', '')} *(Owner: {d.get('owner', 'Team')})*" for d in decisions],
        "",
        "## 4. Extracted Tasks",
        *[
            f"- [{'x' if t.completed else ' '}] **{t.priority}** — {t.title} (@{t.assignee}, Due: {t.due_date})"
            for t in meeting.tasks
        ],
        "",
        "## 5. Full Transcript",
        *[f"- `[{tr.get('time', '00:00')}]` **{tr.get('speaker', 'Speaker')}:** {tr.get('text', '')}" for tr in transcript],
    ]
    return "\n".join(lines)


def export_meeting_as_csv(meeting: Meeting) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Meeting", "Task ID", "Title", "Assignee", "Priority", "Due Date", "Completed"])
    for t in meeting.tasks:
        writer.writerow([meeting.title, t.id, t.title, t.assignee, t.priority, t.due_date, t.completed])
    return buf.getvalue()


def export_meeting_as_ics(meeting: Meeting) -> str:
    start_dt = datetime.now(UTC)
    if meeting.scheduled_iso:
        try:
            start_dt = datetime.fromisoformat(meeting.scheduled_iso).replace(tzinfo=UTC)
        except ValueError:
            pass
    end_dt = start_dt + timedelta(seconds=max(1800, meeting.duration_seconds or 1800))
    dt_fmt = "%Y%m%dT%H%M%SZ"
    summary_escaped = (meeting.summary or meeting.agenda or "").replace("\n", "\\n")
    return "\r\n".join(
        [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Clario AI//Ignite Meeting AI//EN",
            "BEGIN:VEVENT",
            f"UID:{meeting.id}@clario.local",
            f"DTSTAMP:{datetime.now(UTC).strftime(dt_fmt)}",
            f"DTSTART:{start_dt.strftime(dt_fmt)}",
            f"DTEND:{end_dt.strftime(dt_fmt)}",
            f"SUMMARY:{meeting.title}",
            f"DESCRIPTION:{summary_escaped}",
            f"LOCATION:{meeting.platform}",
            "END:VEVENT",
            "END:VCALENDAR",
            "",
        ]
    )


def seed_default_meetings_if_empty(db: Session) -> None:
    """Seed initial Clario demo meetings only when the database has zero meetings."""
    existing_count = db.scalar(select(func.count(Meeting.id))) or 0
    if existing_count > 0:
        return

    seeds = [
        {
            "id": "mtg-101",
            "title": "Project Discussion",
            "date_label": "Nov 26, 2026 • 10:30 AM",
            "source_type": "Uploaded",
            "format": "MP4",
            "duration": "32:40",
            "duration_seconds": 1960,
            "platform": "Google Meet",
            "participants": ["Abhinash (Lead)", "Priya (Backend)", "Rahul (AI)"],
            "status": "Completed",
            "summary": (
                "The team finalized the Clario AI architecture for the 25-hour hackathon. "
                "Frontend screens are built with pure HTML, CSS, and JavaScript while backend "
                "FastAPI endpoints handle speech-to-text transcription, speaker diarization, "
                "and structured task extraction."
            ),
            "discussionPoints": [
                {
                    "time": "00:45",
                    "seconds": 45,
                    "topic": "Frontend & Backend Contract",
                    "detail": "Agreed on REST JSON payload structure for meeting upload, summary text, and task CRUD.",
                },
                {
                    "time": "11:20",
                    "seconds": 680,
                    "topic": "Live Recorder & Import Workflow",
                    "detail": "Defined snapshot-style floating recorder bar and full text preview before saving.",
                },
                {
                    "time": "24:10",
                    "seconds": 1450,
                    "topic": "Hackathon Demo Plan",
                    "detail": "Planned a 3-minute live demo featuring real-time recording and instant action-item extraction.",
                },
            ],
            "decisions": [
                {
                    "text": "Ship Home, Meetings, and Meeting Details screens connected to live FastAPI backend.",
                    "owner": "Abhinash",
                    "time": "09:15",
                    "seconds": 555,
                },
                {
                    "text": "Expose FastAPI /api/v1/meetings/summarize with CORS enabled for local development.",
                    "owner": "Priya",
                    "time": "18:30",
                    "seconds": 1110,
                },
            ],
            "transcript": [
                {
                    "time": "00:12",
                    "seconds": 12,
                    "speaker": "Abhinash",
                    "text": "Welcome everyone. Let's lock down the Clario AI workflow so frontend and backend connect cleanly.",
                },
                {
                    "time": "00:45",
                    "seconds": 45,
                    "speaker": "Priya",
                    "text": "Sounds good. I'll expose /api/v1/meetings/summarize and return summary, decisions, tasks, and full transcript.",
                },
                {
                    "time": "09:15",
                    "seconds": 555,
                    "speaker": "Abhinash",
                    "text": "Perfect. Let's connect Home, Meetings, and Meeting Details directly to SQLite through FastAPI.",
                },
                {
                    "time": "18:30",
                    "seconds": 1110,
                    "speaker": "Rahul",
                    "text": "I'll validate the transcript parser and prepare a crisp 3-minute live demo script for judges.",
                },
            ],
            "tasks": [
                {
                    "id": "t-101-1",
                    "title": "Complete Meetings overview & detail UI pages",
                    "assignee": "Abhinash",
                    "priority": "Urgent",
                    "due_date": "Nov 27, 2026",
                    "completed": True,
                },
                {
                    "id": "t-101-2",
                    "title": "Deploy FastAPI summarization & transcript pipeline",
                    "assignee": "Priya",
                    "priority": "Urgent",
                    "due_date": "Nov 27, 2026",
                    "completed": False,
                },
                {
                    "id": "t-101-3",
                    "title": "Prepare 3-minute hackathon pitch & sample clip",
                    "assignee": "Rahul",
                    "priority": "Important",
                    "due_date": "Nov 28, 2026",
                    "completed": False,
                },
            ],
        },
        {
            "id": "mtg-102",
            "title": "Team Sync",
            "date_label": "Nov 24, 2026 • 11:00 AM",
            "source_type": "Recorded",
            "format": "MP3",
            "duration": "18:20",
            "duration_seconds": 1100,
            "platform": "Zoom Meeting",
            "participants": ["Abhinash (Lead)", "Sneha (UI/UX)", "Priya (Backend)"],
            "status": "Completed",
            "summary": (
                "Reviewed intro screen typography, Clario AI Help Center documentation, and "
                "login/signup visual alignment. Confirmed GitHub feature-branch workflow so "
                "teammates work in parallel without merge conflicts."
            ),
            "discussionPoints": [
                {
                    "time": "01:10",
                    "seconds": 70,
                    "topic": "Visual Identity & Proportions",
                    "detail": "Refined navbar pill spacing and monochrome black + silver-gray contrast.",
                },
                {
                    "time": "08:40",
                    "seconds": 520,
                    "topic": "GitHub Branch Collaboration",
                    "detail": "Frontend pushes to feat/intro-login-signup; backend pushes to feat/login-signup-backend.",
                },
            ],
            "decisions": [
                {
                    "text": "Keep monochrome black and silver-gray design consistent across every dashboard page.",
                    "owner": "Sneha",
                    "time": "04:55",
                    "seconds": 295,
                },
            ],
            "transcript": [
                {
                    "time": "00:18",
                    "seconds": 18,
                    "speaker": "Sneha",
                    "text": "The monochrome palette looks super clean. Let's keep the same dark cards across Meetings and Details.",
                },
                {
                    "time": "04:55",
                    "seconds": 295,
                    "speaker": "Abhinash",
                    "text": "Agreed. I'll push the frontend branch so everyone can pull it and review.",
                },
                {
                    "time": "08:40",
                    "seconds": 520,
                    "speaker": "Priya",
                    "text": "I'll push backend APIs on a separate branch and share the Swagger docs link.",
                },
            ],
            "tasks": [
                {
                    "id": "t-102-1",
                    "title": "Push intro & login/signup branch to GitHub",
                    "assignee": "Abhinash",
                    "priority": "Important",
                    "due_date": "Nov 24, 2026",
                    "completed": True,
                },
                {
                    "id": "t-102-2",
                    "title": "Finalize Tasks & Analytics mockup screens",
                    "assignee": "Sneha",
                    "priority": "Medium",
                    "due_date": "Nov 26, 2026",
                    "completed": False,
                },
            ],
        },
        {
            "id": "mtg-103",
            "title": "Quarterly Review",
            "date_label": "Nov 20, 2026 • 03:00 PM",
            "source_type": "Uploaded",
            "format": "WAV",
            "duration": "41:15",
            "duration_seconds": 2475,
            "platform": "Microsoft Teams",
            "participants": ["Abhinash (Lead)", "Product Team"],
            "status": "Pending",
            "summary": "",
            "discussionPoints": [],
            "decisions": [],
            "transcript": [],
            "tasks": [],
        },
        {
            "id": "mtg-104",
            "title": "Hackathon Final Demo Dry Run",
            "date_label": "Dec 23, 2026 • 09:00 AM",
            "scheduled_iso": "2026-12-23T09:00",
            "reminder_minutes": 10,
            "source_type": "Scheduled",
            "format": "LIVE",
            "duration": "Scheduled (30m)",
            "duration_seconds": 1800,
            "platform": "Google Meet",
            "participants": ["Abhinash", "Priya", "Rahul", "Sneha"],
            "agenda": "Test live microphone capture, audio upload summarization, and final judge Q&A.",
            "status": "Upcoming",
            "summary": "",
            "discussionPoints": [],
            "decisions": [],
            "transcript": [],
            "tasks": [
                {
                    "id": "t-104-1",
                    "title": "Verify microphone & screen capture permissions before demo",
                    "assignee": "Abhinash",
                    "priority": "Urgent",
                    "due_date": "Dec 23, 2026",
                    "completed": False,
                },
            ],
        },
    ]

    for seed in seeds:
        meeting = Meeting(
            id=seed["id"],
            title=seed["title"],
            date_label=seed["date_label"],
            scheduled_iso=seed.get("scheduled_iso", ""),
            reminder_minutes=seed.get("reminder_minutes", 10),
            source_type=seed["source_type"],
            format=seed["format"],
            duration=seed["duration"],
            duration_seconds=seed["duration_seconds"],
            platform=seed["platform"],
            agenda=seed.get("agenda", ""),
            status=seed["status"],
            summary=seed["summary"],
            participants_json=json.dumps(seed["participants"]),
            discussion_points_json=json.dumps(seed["discussionPoints"]),
            decisions_json=json.dumps(seed["decisions"]),
            transcript_json=json.dumps(seed["transcript"]),
        )
        for t in seed["tasks"]:
            meeting.tasks.append(
                Task(
                    id=t.get("id") or f"t-{uuid4().hex[:10]}",
                    meeting_id=meeting.id,
                    title=t["title"],
                    assignee=t["assignee"],
                    priority=t["priority"],
                    due_date=t["due_date"],
                    completed=t["completed"],
                )
            )
        if meeting.status == "Completed":
            meeting.summary_text = regenerate_meeting_report(meeting)
        db.add(meeting)

    db.commit()
