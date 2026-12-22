import base64
import json
import mimetypes
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


def _offset_iso(days: int) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def _format_short_date(iso_str: str) -> str:
    try:
        y, m, d = [int(x) for x in iso_str.split("-")]
        dt = date(y, m, d)
        return dt.strftime("%b %d, %Y")
    except Exception:
        return iso_str or "Upcoming"


def _parse_timestamp_seconds(ts: str) -> int:
    parts = [p for p in re.split(r"[:.]", ts.strip()) if p.isdigit()]
    if len(parts) >= 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
    if len(parts) == 2:
        return int(parts[0]) * 60 + int(parts[1])
    return 0


def parse_text_transcript(raw_text: str, speaker_id_enabled: bool = True) -> list[dict[str, Any]]:
    """Parse VTT, SRT, or plain-text transcripts into structured speaker segments."""
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    segments: list[dict[str, Any]] = []
    current_time = "00:00"
    current_sec = 0

    ts_pattern = re.compile(r"(\d{1,2}:\d{2}(?::\d{2})?)")
    speaker_pattern = re.compile(r"^([A-Za-z][A-Za-z0-9 ._-]{1,28})\s*:\s*(.+)$")

    for line in lines:
        if line.upper().startswith("WEBVTT") or line.isdigit():
            continue
        if "-->" in line:
            m = ts_pattern.search(line)
            if m:
                raw_ts = m.group(1)
                current_sec = _parse_timestamp_seconds(raw_ts)
                mins, secs = divmod(current_sec, 60)
                current_time = f"{mins:02d}:{secs:02d}"
            continue

        # Inline timestamp like [01:20] Speaker: text
        inline_ts = re.match(r"^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)$", line)
        if inline_ts:
            current_sec = _parse_timestamp_seconds(inline_ts.group(1))
            mins, secs = divmod(current_sec, 60)
            current_time = f"{mins:02d}:{secs:02d}"
            line = inline_ts.group(2).strip()

        sp_match = speaker_pattern.match(line)
        if sp_match:
            speaker = sp_match.group(1).strip() if speaker_id_enabled else "Participant"
            text = sp_match.group(2).strip()
        else:
            speaker = "Speaker 1" if speaker_id_enabled else "Participant"
            text = line

        if text:
            if not segments or current_sec == 0:
                est_sec = len(segments) * 20
                if current_sec == 0 and len(segments) > 0:
                    mins, secs = divmod(est_sec, 60)
                    current_time = f"{mins:02d}:{secs:02d}"
                    current_sec = est_sec
            segments.append(
                {
                    "time": current_time,
                    "seconds": current_sec,
                    "speaker": speaker,
                    "text": text,
                }
            )
    return segments


def build_plain_text_report(payload: dict[str, Any]) -> str:
    participants = ", ".join(payload.get("participants") or ["Team Members"])
    lines = [
        "CLARIO AI — MEETING SUMMARY REPORT",
        "==================================================",
        f"Meeting Title : {payload.get('title', 'Untitled Meeting')}",
        f"Date & Time   : {payload.get('dateLabel', '')}",
        f"Source        : {payload.get('sourceType', 'Uploaded')} ({payload.get('format', 'FILE')})",
        f"Platform      : {payload.get('platform', 'Clario Workspace')}",
        f"Duration      : {payload.get('duration', '15:00')}",
        f"Participants  : {participants}",
        f"Status        : {payload.get('status', 'Completed')}",
        "",
        "1. AI SUMMARY",
        "--------------------------------------------------",
        payload.get("summary") or "No summary generated yet.",
        "",
        "2. KEY DISCUSSION POINTS",
        "--------------------------------------------------",
    ]
    for pt in payload.get("discussionPoints") or []:
        lines.append(f"- [{pt.get('time', '00:00')}] {pt.get('topic', 'Topic')}: {pt.get('detail', '')}")

    lines.extend(["", "3. IMPORTANT DECISIONS", "--------------------------------------------------"])
    for idx, dec in enumerate(payload.get("decisions") or [], start=1):
        lines.append(
            f"{idx}. {dec.get('text', '')} (Owner: {dec.get('owner', 'Team')} • {dec.get('time', '00:00')})"
        )

    lines.extend(["", "4. EXTRACTED TASKS", "--------------------------------------------------"])
    for task in payload.get("tasks") or []:
        status_label = str(task.get("status", "Pending")).upper()
        prio = task.get("priority", "Medium")
        lines.append(
            f"- [{status_label} | {prio}] {task.get('title', '')} — {task.get('assignee', 'Unassigned')} (Due: {task.get('dueDate', 'Upcoming')})"
        )

    lines.extend(["", "5. FULL TRANSCRIPT", "--------------------------------------------------"])
    for tr in payload.get("transcript") or []:
        lines.append(f"[{tr.get('time', '00:00')}] {tr.get('speaker', 'Speaker')}: {tr.get('text', '')}")

    return "\n".join(lines)


def _deterministic_nlp_extract(
    *,
    title: str,
    file_name: str,
    segments: list[dict[str, Any]],
    ai_prefs: dict[str, Any],
) -> dict[str, Any]:
    summary_length = ai_prefs.get("summaryLength", "detailed")
    auto_tasks = ai_prefs.get("autoTaskExtraction", True)
    speaker_id = ai_prefs.get("speakerIdentification", True)

    participants = sorted({seg["speaker"] for seg in segments if seg.get("speaker")}) or [
        "Abhinash (Host)",
        "Team",
    ]

    # Decisions extraction
    decision_re = re.compile(
        r"\b(decided|agreed|approved|confirmed|let'?s|we will go with|finalized|concluded)\b",
        re.IGNORECASE,
    )
    decisions: list[dict[str, Any]] = []
    for seg in segments:
        if decision_re.search(seg["text"]):
            decisions.append(
                {
                    "text": seg["text"],
                    "owner": seg["speaker"],
                    "time": seg["time"],
                    "seconds": seg["seconds"],
                }
            )
    if not decisions and segments:
        decisions.append(
            {
                "text": f"Aligned on key deliverables and follow-up actions for {title}.",
                "owner": participants[0],
                "time": segments[0]["time"],
                "seconds": segments[0]["seconds"],
            }
        )

    # Action item / commitment extraction
    task_re = re.compile(
        r"\b(i'?ll|i will|we'?ll|we will|please|need to|needs to|must|should|by tomorrow|by friday|by today|action item|todo|fix|deploy|send|prepare|review|complete|share)\b",
        re.IGNORECASE,
    )
    tasks: list[dict[str, Any]] = []
    if auto_tasks:
        for seg in segments:
            if task_re.search(seg["text"]):
                lower = seg["text"].lower()
                if any(k in lower for k in ("today", "asap", "urgent", "critical", "blocking")):
                    due_iso = _offset_iso(0)
                    priority = "Urgent"
                elif "tomorrow" in lower:
                    due_iso = _offset_iso(1)
                    priority = "Important"
                else:
                    due_iso = _offset_iso(2)
                    priority = "Important" if "friday" in lower or "deadline" in lower else "Medium"

                clean_title = re.sub(
                    r"^(i'?ll|i will|we'?ll|we will|please|can you)\s+",
                    "",
                    seg["text"],
                    flags=re.IGNORECASE,
                ).strip()
                clean_title = (clean_title[:110].rstrip(".") or f"Follow up from {title}")
                clean_title = clean_title[0].upper() + clean_title[1:]

                tasks.append(
                    {
                        "title": clean_title,
                        "description": f'Extracted from "{title}" at {seg["time"]}.',
                        "assignee": seg["speaker"] if speaker_id else "Team Member",
                        "priority": priority,
                        "status": "Pending",
                        "dueIso": due_iso,
                        "dueDate": _format_short_date(due_iso),
                        "sourceQuote": seg["text"],
                        "sourceTime": seg["time"],
                    }
                )
        if not tasks:
            due_iso = _offset_iso(1)
            tasks.append(
                {
                    "title": f'Review and share "{title}" summary with participants',
                    "description": f"Verify generated notes from {file_name} and confirm next steps.",
                    "assignee": participants[0],
                    "priority": "Important",
                    "status": "Pending",
                    "dueIso": due_iso,
                    "dueDate": _format_short_date(due_iso),
                    "sourceQuote": segments[0]["text"] if segments else "",
                    "sourceTime": segments[0]["time"] if segments else "00:00",
                }
            )

    # Discussion points
    discussion_points: list[dict[str, Any]] = []
    if segments:
        step = max(1, len(segments) // 3)
        for idx in range(0, len(segments), step):
            seg = segments[idx]
            discussion_points.append(
                {
                    "time": seg["time"],
                    "seconds": seg["seconds"],
                    "topic": f"Discussion Segment {len(discussion_points) + 1} ({seg['speaker']})",
                    "detail": seg["text"],
                }
            )
            if len(discussion_points) >= 4:
                break

    # Summary text respecting Short vs Detailed AI Preference
    if segments:
        snippet = " ".join(s["text"] for s in segments[: (2 if summary_length == "short" else 5)])
        if len(snippet) > (240 if summary_length == "short" else 520):
            snippet = snippet[: (237 if summary_length == "short" else 517)].rsplit(" ", 1)[0] + "..."
        summary = (
            f'Summary of "{title}" ({len(participants)} participant(s), {len(decisions)} decision(s), '
            f"{len(tasks)} extracted task(s)): {snippet}"
        )
    else:
        summary = (
            f'Processed "{title}" ({file_name}). Audio/video file is stored on the Clario backend for '
            f"live playback. Add GEMINI_API_KEY in backend/.env to enable automated AI speech-to-text "
            f"transcription for binary audio/video files, or upload a .vtt/.srt/.txt transcript for instant NLP extraction."
        )
        discussion_points = [
            {
                "time": "00:15",
                "seconds": 15,
                "topic": "Recording Captured & Stored",
                "detail": f'Saved media file "{file_name}" cleanly on backend storage for synchronized playback.',
            },
            {
                "time": "01:00",
                "seconds": 60,
                "topic": "Key Follow-Up Alignment",
                "detail": f'Action items and editable summary initialized for "{title}".',
            },
        ]
        segments = [
            {
                "time": "00:05",
                "seconds": 5,
                "speaker": participants[0],
                "text": f'Recording "{file_name}" uploaded to Clario backend. Configure GEMINI_API_KEY in backend/.env for automatic AI audio transcription.',
            }
        ]

    return {
        "participants": participants,
        "summary": summary,
        "discussionPoints": discussion_points,
        "decisions": decisions[:6],
        "tasks": tasks[:10],
        "transcript": segments,
    }


async def _try_gemini_extract(
    *,
    title: str,
    file_path: Path | None,
    raw_text: str | None,
    ai_prefs: dict[str, Any],
) -> dict[str, Any] | None:
    """Optional live Gemini 2.5 Flash multimodal audio/text extraction via REST API."""
    api_key = settings.GEMINI_API_KEY.strip()
    if not api_key:
        return None

    summary_length = ai_prefs.get("summaryLength", "detailed")
    auto_tasks = ai_prefs.get("autoTaskExtraction", True)
    speaker_id = ai_prefs.get("speakerIdentification", True)

    prompt = (
        f'You are Clario AI, an enterprise meeting summarization and task management engine.\n'
        f'Meeting title: "{title}". Today is {date.today().isoformat()}.\n'
        f'Preferences: summary_length="{summary_length}", auto_task_extraction={auto_tasks}, '
        f"speaker_identification={speaker_id}.\n"
        "Return ONLY valid JSON matching this exact structure:\n"
        "{\n"
        '  "participants": ["Name 1"],\n'
        '  "summary": "Concise or detailed executive summary",\n'
        '  "discussionPoints": [{"time": "00:30", "seconds": 30, "topic": "Topic", "detail": "Detail"}],\n'
        '  "decisions": [{"text": "Decision", "owner": "Owner", "time": "01:10", "seconds": 70}],\n'
        '  "tasks": [{"title": "Task", "description": "Desc", "assignee": "Owner", "priority": "Urgent|Important|Medium|Low", "status": "Pending", "dueIso": "YYYY-MM-DD", "sourceQuote": "Quote", "sourceTime": "01:20"}],\n'
        '  "transcript": [{"time": "00:05", "seconds": 5, "speaker": "Speaker 1", "text": "Spoken line"}]\n'
        "}\n"
        "If auto_task_extraction is false, return an empty tasks array."
    )

    parts: list[dict[str, Any]] = [{"text": prompt}]
    if raw_text:
        parts.append({"text": f"MEETING TRANSCRIPT:\n{raw_text[:60000]}"})
    elif file_path and file_path.exists():
        file_bytes = file_path.read_bytes()
        # Inline limit ~18MB for REST payload safety
        if len(file_bytes) > 18 * 1024 * 1024:
            logger.warning("File too large for inline Gemini REST call; using local fallback.")
            return None
        mime_type, _ = mimetypes.guess_type(str(file_path))
        if not mime_type:
            mime_type = "audio/webm" if file_path.suffix.lower() == ".webm" else "audio/mpeg"
        parts.append(
            {
                "inline_data": {
                    "mime_type": mime_type,
                    "data": base64.b64encode(file_bytes).decode("ascii"),
                }
            }
        )
    else:
        return None

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent?key={api_key}"
    )
    body = {
        "contents": [{"parts": parts}],
        "generationConfig": {"responseMimeType": "application/json"},
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, json=body)
            resp.raise_for_status()
            data = resp.json()
            text_out = data["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(text_out)
            for t in parsed.get("tasks") or []:
                due_iso = t.get("dueIso") or _offset_iso(2)
                t["dueIso"] = due_iso
                t["dueDate"] = _format_short_date(due_iso)
                t["status"] = "Pending"
            return parsed
    except Exception as exc:
        logger.warning("Gemini extraction failed (%s); falling back to local extractor.", exc)
        return None


async def analyze_meeting_media(
    *,
    title: str,
    file_name: str,
    file_path: Path | None,
    ai_prefs: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run Gemini AI extraction if configured, else parse text transcript / audio metadata."""
    prefs = ai_prefs or {
        "summaryLength": "detailed",
        "autoTaskExtraction": True,
        "speakerIdentification": True,
    }

    raw_text: str | None = None
    ext = Path(file_name).suffix.lower()
    if file_path and file_path.exists() and ext in {".txt", ".vtt", ".srt", ".md"}:
        raw_text = file_path.read_text(encoding="utf-8", errors="ignore")

    gemini_result = await _try_gemini_extract(
        title=title,
        file_path=file_path,
        raw_text=raw_text,
        ai_prefs=prefs,
    )
    if gemini_result:
        return gemini_result

    segments = (
        parse_text_transcript(raw_text, speaker_id_enabled=prefs.get("speakerIdentification", True))
        if raw_text
        else []
    )
    return _deterministic_nlp_extract(
        title=title,
        file_name=file_name,
        segments=segments,
        ai_prefs=prefs,
    )
