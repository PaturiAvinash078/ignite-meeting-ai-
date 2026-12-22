import re
from pathlib import Path
from typing import Any

from app.core.logging import get_logger
from app.utils.transcript_parser import format_seconds, parse_transcript_text

logger = get_logger(__name__)

_DECISION_KEYWORDS = (
    "decided",
    "agreed",
    "confirmed",
    "approved",
    "finalized",
    "lock down",
    "locked",
    "let's go with",
    "we will use",
    "ship ",
    "conclusion",
)
_TASK_KEYWORDS = (
    "will ",
    "i'll ",
    "need to",
    "needs to",
    "should ",
    "action item",
    "todo",
    "to-do",
    "follow up",
    "prepare",
    "deploy",
    "complete",
    "fix ",
    "send ",
    "schedule",
    "review",
    "update",
)
_URGENT_KEYWORDS = ("urgent", "asap", "immediately", "today", "blocker", "critical")
_IMPORTANT_KEYWORDS = ("important", "tomorrow", "priority", "high", "demo", "deadline")
_DUE_RE = re.compile(
    r"\b(today|tomorrow|next\s+\w+|this\s+week|by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|[A-Z][a-z]{2,8}\s+\d{1,2}))\b",
    re.IGNORECASE,
)


def build_plain_text_report(
    *,
    title: str,
    date_label: str,
    source_type: str,
    fmt: str,
    platform: str,
    duration: str,
    participants: list[str],
    status: str,
    summary: str,
    discussion_points: list[dict[str, Any]],
    decisions: list[dict[str, Any]],
    tasks: list[dict[str, Any]],
    transcript: list[dict[str, Any]],
) -> str:
    lines = [
        "CLARIO AI — MEETING SUMMARY REPORT",
        "==================================================",
        f"Meeting Title : {title}",
        f"Date & Time   : {date_label}",
        f"Source        : {source_type or 'Uploaded'} ({fmt or 'MP4'})",
        f"Platform      : {platform or 'Clario Workspace'}",
        f"Duration      : {duration or '15:00'}",
        f"Participants  : {', '.join(participants) if participants else 'Team Members'}",
        f"Status        : {status}",
        "",
        "1. AI SUMMARY",
        "--------------------------------------------------",
        summary or "Summary pending generation.",
        "",
        "2. KEY DISCUSSION POINTS",
        "--------------------------------------------------",
        *[
            f"- [{p.get('time', '00:00')}] {p.get('topic', 'Topic')}: {p.get('detail', '')}"
            for p in discussion_points
        ],
        "",
        "3. IMPORTANT DECISIONS",
        "--------------------------------------------------",
        *[
            f"{idx}. {d.get('text', '')} (Owner: {d.get('owner', 'Team')} • {d.get('time', '00:00')})"
            for idx, d in enumerate(decisions, start=1)
        ],
        "",
        "4. EXTRACTED TASKS",
        "--------------------------------------------------",
        *[
            f"- [{'DONE' if t.get('completed') else str(t.get('priority', 'MEDIUM')).upper()}] "
            f"{t.get('title', '')} — {t.get('assignee', 'Unassigned')} (Due: {t.get('dueDate', 'Upcoming')})"
            for t in tasks
        ],
        "",
        "5. FULL TRANSCRIPT",
        "--------------------------------------------------",
        *[
            f"[{tr.get('time', '00:00')}] {tr.get('speaker', 'Speaker')}: {tr.get('text', '')}"
            for tr in transcript
        ],
    ]
    return "\n".join(lines)


def _try_local_whisper(file_path: Path) -> list[dict[str, Any]] | None:
    """Use optional free open-source faster-whisper if installed in the environment."""
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except ImportError:
        return None

    try:
        model = WhisperModel("tiny", compute_type="int8")
        segments, _ = model.transcribe(str(file_path))
        results: list[dict[str, Any]] = []
        for seg in segments:
            text = (seg.text or "").strip()
            if not text:
                continue
            start = int(seg.start)
            results.append(
                {
                    "time": format_seconds(start),
                    "seconds": start,
                    "speaker": "Speaker",
                    "text": text,
                }
            )
        return results or None
    except Exception as exc:  # pragma: no cover - optional dependency runtime guard
        logger.warning("Local faster-whisper transcription failed: %s", exc)
        return None


def _detect_priority(text: str) -> str:
    lower = text.lower()
    if any(kw in lower for kw in _URGENT_KEYWORDS):
        return "Urgent"
    if any(kw in lower for kw in _IMPORTANT_KEYWORDS):
        return "Important"
    return "Medium"


def _detect_due_date(text: str) -> str:
    match = _DUE_RE.search(text)
    if match:
        return match.group(1).strip().title()
    return "This Week"


def _extract_from_transcript(
    *,
    title: str,
    transcript: list[dict[str, Any]],
) -> dict[str, Any]:
    participants: list[str] = []
    for entry in transcript:
        sp = str(entry.get("speaker", "")).strip()
        if sp and sp not in participants:
            participants.append(sp)
    if not participants:
        participants = ["Team"]

    decisions: list[dict[str, Any]] = []
    tasks: list[dict[str, Any]] = []
    for entry in transcript:
        text = str(entry.get("text", "")).strip()
        lower = text.lower()
        time_label = str(entry.get("time", "00:00"))
        seconds = int(entry.get("seconds", 0))
        speaker = str(entry.get("speaker", "Team"))

        if any(kw in lower for kw in _DECISION_KEYWORDS) and len(decisions) < 8:
            decisions.append(
                {
                    "text": text,
                    "owner": speaker,
                    "time": time_label,
                    "seconds": seconds,
                }
            )

        if any(kw in lower for kw in _TASK_KEYWORDS) and len(tasks) < 10:
            cleaned = re.sub(
                r"^(?:action item|todo|to-do)\s*[:\-]\s*", "", text, flags=re.IGNORECASE
            ).strip()
            if len(cleaned) >= 8:
                tasks.append(
                    {
                        "title": cleaned[:240],
                        "assignee": speaker if speaker != "Speaker" else "Team",
                        "priority": _detect_priority(cleaned),
                        "dueDate": _detect_due_date(cleaned),
                        "completed": False,
                    }
                )

    # Pick up to 4 representative discussion points spaced across the transcript
    discussion_points: list[dict[str, Any]] = []
    step = max(1, len(transcript) // 4)
    for idx in range(0, len(transcript), step):
        if len(discussion_points) >= 4:
            break
        entry = transcript[idx]
        words = str(entry.get("text", "")).split()
        topic = " ".join(words[:5]).rstrip(".,;:") if words else f"Segment {idx + 1}"
        discussion_points.append(
            {
                "time": str(entry.get("time", "00:00")),
                "seconds": int(entry.get("seconds", 0)),
                "topic": topic,
                "detail": str(entry.get("text", "")),
            }
        )

    duration_seconds = max(
        (int(entry.get("seconds", 0)) for entry in transcript), default=60
    ) + 20
    duration = format_seconds(duration_seconds)

    if not decisions:
        decisions.append(
            {
                "text": f"Reviewed key topics and aligned next steps for {title}.",
                "owner": participants[0],
                "time": transcript[0]["time"],
                "seconds": transcript[0]["seconds"],
            }
        )

    if not tasks:
        tasks.append(
            {
                "title": f'Review and share "{title}" summary with stakeholders',
                "assignee": participants[0],
                "priority": "Important",
                "dueDate": "Tomorrow",
                "completed": False,
            }
        )

    preview_lines = [str(e.get("text", "")).strip() for e in transcript[:3]]
    summary = (
        f'Processed "{title}" ({len(transcript)} transcript segments, '
        f"{len(participants)} participant{'s' if len(participants) != 1 else ''}). "
        f"Highlights: {' '.join(preview_lines)[:420]}"
    )

    return {
        "participants": participants,
        "summary": summary,
        "discussionPoints": discussion_points,
        "decisions": decisions,
        "tasks": tasks,
        "transcript": transcript,
        "duration": duration,
        "durationSeconds": duration_seconds,
    }


def process_meeting_content(
    *,
    title: str,
    file_name: str,
    file_format: str,
    source_type: str = "Uploaded",
    platform: str = "Clario Workspace",
    date_label: str,
    file_path: Path | None = None,
    file_size_bytes: int = 0,
    duration_override: str | None = None,
    duration_seconds_override: int | None = None,
) -> dict[str, Any]:
    """
    Free & open-source meeting processor:
    1. For TXT/VTT/SRT uploads: parses real transcript and extracts topics/decisions/tasks.
    2. For audio/video uploads: runs optional local faster-whisper if installed;
       otherwise generates a clean structured draft referencing the real stored media file.
    """
    ext = file_format.lower().lstrip(".")
    transcript: list[dict[str, Any]] = []
    processor_mode = "heuristic-oss"

    if file_path and file_path.exists():
        if ext in {"txt", "vtt", "srt"}:
            raw_text = file_path.read_text(encoding="utf-8", errors="replace")
            transcript = parse_transcript_text(raw_text, ext)
            processor_mode = "transcript-parser-oss"
        elif ext in {"mp3", "wav", "m4a", "ogg", "mp4", "mov", "webm"}:
            whisper_lines = _try_local_whisper(file_path)
            if whisper_lines:
                transcript = whisper_lines
                processor_mode = "faster-whisper-local"

    if transcript:
        extracted = _extract_from_transcript(title=title, transcript=transcript)
        if duration_override:
            extracted["duration"] = duration_override
        if duration_seconds_override:
            extracted["durationSeconds"] = duration_seconds_override
    else:
        size_kb = max(1, round(file_size_bytes / 1024)) if file_size_bytes else 0
        size_note = f"{size_kb / 1024:.2f} MB" if size_kb >= 1024 else f"{size_kb} KB"
        duration_sec = duration_seconds_override or 750
        duration = duration_override or format_seconds(duration_sec)
        extracted = {
            "participants": ["Host", "Team Member"],
            "summary": (
                f'Stored "{title}" ({file_name} • {file_format.upper()}'
                f"{f', {size_note}' if size_kb else ''}) in the Clario backend using free local storage. "
                "Install optional open-source `faster-whisper` (or upload a .VTT/.SRT/.TXT transcript) "
                "for automatic speech-to-text extraction; you can edit this summary and add tasks directly below."
            ),
            "discussionPoints": [
                {
                    "time": "00:00",
                    "seconds": 0,
                    "topic": "Uploaded Media Ready",
                    "detail": f'Source file "{file_name}" saved and available for synchronized playback.',
                },
                {
                    "time": "00:30",
                    "seconds": 30,
                    "topic": "Next Step: Review or Transcribe",
                    "detail": "Add notes, decisions, and tasks below, or enable local faster-whisper for auto-transcription.",
                },
            ],
            "decisions": [
                {
                    "text": f'Saved "{title}" to workspace meetings library for review.',
                    "owner": "Host",
                    "time": "00:00",
                    "seconds": 0,
                }
            ],
            "tasks": [
                {
                    "title": f'Review recording "{title}" and refine summary notes',
                    "assignee": "Host",
                    "priority": "Important",
                    "dueDate": "Tomorrow",
                    "completed": False,
                }
            ],
            "transcript": [
                {
                    "time": "00:00",
                    "seconds": 0,
                    "speaker": "System",
                    "text": (
                        f'Media file "{file_name}" uploaded to local backend. '
                        "Upload a .vtt/.srt/.txt transcript or install faster-whisper for automatic speech-to-text."
                    ),
                }
            ],
            "duration": duration,
            "durationSeconds": duration_sec,
        }

    summary_text = build_plain_text_report(
        title=title,
        date_label=date_label,
        source_type=source_type,
        fmt=file_format.upper(),
        platform=platform,
        duration=extracted["duration"],
        participants=extracted["participants"],
        status="Completed",
        summary=extracted["summary"],
        discussion_points=extracted["discussionPoints"],
        decisions=extracted["decisions"],
        tasks=extracted["tasks"],
        transcript=extracted["transcript"],
    )

    return {
        **extracted,
        "summaryText": summary_text,
        "processorMode": processor_mode,
    }
