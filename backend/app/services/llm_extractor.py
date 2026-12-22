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


def parse_text_transcript(
    raw_text: str,
    speaker_id_enabled: bool = True,
    default_speaker: str = "Speaker 1",
) -> list[dict[str, Any]]:
    """Parse VTT, SRT, timestamped live captions, or plain-text paragraphs into speaker segments."""
    raw_lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    # If user pasted or spoke a single long paragraph without newlines, split into sentences
    if len(raw_lines) == 1 and len(raw_lines[0]) > 140:
        sentence_chunks = [
            s.strip() for s in re.split(r"(?<=[.!?])\s+", raw_lines[0]) if s.strip()
        ]
        if len(sentence_chunks) > 1:
            raw_lines = sentence_chunks

    segments: list[dict[str, Any]] = []
    current_time = "00:00"
    current_sec = 0
    explicit_ts = False

    ts_pattern = re.compile(r"(\d{1,2}:\d{2}(?::\d{2})?)")
    speaker_pattern = re.compile(r"^([A-Za-z][A-Za-z0-9 ._-]{1,28})\s*:\s*(.+)$")

    for line in raw_lines:
        if line.upper().startswith("WEBVTT") or line.isdigit():
            continue
        if "-->" in line:
            m = ts_pattern.search(line)
            if m:
                current_sec = _parse_timestamp_seconds(m.group(1))
                mins, secs = divmod(current_sec, 60)
                current_time = f"{mins:02d}:{secs:02d}"
                explicit_ts = True
            continue

        # Inline timestamp like [01:20] Speaker: text
        inline_ts = re.match(r"^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)$", line)
        if inline_ts:
            current_sec = _parse_timestamp_seconds(inline_ts.group(1))
            mins, secs = divmod(current_sec, 60)
            current_time = f"{mins:02d}:{secs:02d}"
            explicit_ts = True
            line = inline_ts.group(2).strip()

        sp_match = speaker_pattern.match(line)
        if sp_match:
            speaker = sp_match.group(1).strip() if speaker_id_enabled else "Participant"
            text = sp_match.group(2).strip()
        else:
            speaker = (default_speaker or "Speaker 1") if speaker_id_enabled else "Participant"
            text = line

        if text:
            if not explicit_ts and len(segments) > 0:
                est_sec = len(segments) * 15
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
            explicit_ts = False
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
        f"Duration      : {payload.get('duration', '01:00')}",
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
        lines.append(
            f"- [{pt.get('time', '00:00')}] {pt.get('topic', 'Topic')}: {pt.get('detail', '')}"
        )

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
        lines.append(
            f"[{tr.get('time', '00:00')}] {tr.get('speaker', 'Speaker')}: {tr.get('text', '')}"
        )

    return "\n".join(lines)


def _detect_assignee(text: str, fallback_speaker: str, speaker_id: bool) -> str:
    if not speaker_id:
        return "Team Member"
    # Match patterns like "Priya will ...", "assign to Rahul", "Rahul should ..."
    m = re.search(
        r"\b(?:assign(?:ed)?\s+to|for)\s+([A-Z][a-z]{2,18})\b",
        text,
    )
    if m:
        return m.group(1)
    m2 = re.match(
        r"^([A-Z][a-z]{2,18})\s+(?:will|should|needs?\s+to|must|can)\b",
        text.strip(),
    )
    if m2 and m2.group(1).lower() not in {"we", "they", "this", "that", "there", "please"}:
        return m2.group(1)
    return fallback_speaker or "Host"


def _detect_deadline(lower_text: str) -> tuple[str, str]:
    iso_match = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", lower_text)
    if iso_match:
        return iso_match.group(1), "Important"
    if any(k in lower_text for k in ("today", "tonight", "asap", "urgent", "critical", "immediately", "blocking")):
        return _offset_iso(0), "Urgent"
    if "tomorrow" in lower_text:
        return _offset_iso(1), "Important"
    if "next week" in lower_text:
        return _offset_iso(7), "Medium"
    if "friday" in lower_text or "deadline" in lower_text or "important" in lower_text:
        return _offset_iso(2), "Important"
    return _offset_iso(2), "Medium"


def _make_topic_heading(text: str, idx: int) -> str:
    words = [w.strip(".,!?;:\"'()") for w in text.split() if len(w.strip(".,!?;:\"'()")) > 2]
    stop = {"the", "and", "that", "this", "with", "for", "from", "have", "will", "should", "need", "about", "going"}
    keywords = [w.capitalize() for w in words if w.lower() not in stop][:4]
    if keywords:
        return " ".join(keywords)
    return f"Discussion Point {idx + 1}"


def _deterministic_nlp_extract(
    *,
    title: str,
    file_name: str,
    segments: list[dict[str, Any]],
    ai_prefs: dict[str, Any],
    owner_name: str = "Host",
    duration_label: str = "01:00",
    file_size_bytes: int = 0,
    engine: str = "nlp",
) -> dict[str, Any]:
    summary_length = ai_prefs.get("summaryLength", "detailed")
    auto_tasks = ai_prefs.get("autoTaskExtraction", True)
    speaker_id = ai_prefs.get("speakerIdentification", True)

    participants = sorted({seg["speaker"] for seg in segments if seg.get("speaker")}) or [
        owner_name or "Host",
    ]

    # Decisions extraction
    decision_re = re.compile(
        r"\b(decided|decide|agreed|agree|approved|approve|confirmed|confirm|let'?s|we will go with|finalized|finalize|concluded|selected|chosen|approved)\b",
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
                "text": f"Aligned on key points and next steps for {title}.",
                "owner": participants[0],
                "time": segments[0]["time"],
                "seconds": segments[0]["seconds"],
            }
        )

    # Action item / commitment extraction
    task_re = re.compile(
        r"\b(i'?ll|i will|we'?ll|we will|please|need to|needs to|must|should|assign|by tomorrow|by friday|by today|action item|todo|task|fix|deploy|send|prepare|review|complete|share|build|create|update|schedule|submit|check|finish)\b",
        re.IGNORECASE,
    )
    tasks: list[dict[str, Any]] = []
    seen_task_titles: set[str] = set()
    if auto_tasks:
        for seg in segments:
            if task_re.search(seg["text"]):
                lower = seg["text"].lower()
                due_iso, priority = _detect_deadline(lower)
                assignee = _detect_assignee(seg["text"], seg["speaker"], speaker_id)

                clean_title = re.sub(
                    r"^(okay|so|also|and|well|hey|hi)?[,\s]*(i'?ll|i will|we'?ll|we will|please|can you|let'?s)\s+",
                    "",
                    seg["text"],
                    flags=re.IGNORECASE,
                ).strip()
                clean_title = clean_title[:110].rstrip(".") or f"Follow up from {title}"
                clean_title = clean_title[0].upper() + clean_title[1:]
                key = clean_title.lower()
                if key in seen_task_titles:
                    continue
                seen_task_titles.add(key)

                tasks.append(
                    {
                        "title": clean_title,
                        "description": f'Extracted from "{title}" at {seg["time"]}.',
                        "assignee": assignee,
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
                    "title": f'Review and follow up on "{title}"',
                    "description": f"Review saved recording ({file_name}) and assign any additional action items.",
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
        step = max(1, len(segments) // 4)
        for idx in range(0, len(segments), step):
            seg = segments[idx]
            discussion_points.append(
                {
                    "time": seg["time"],
                    "seconds": seg["seconds"],
                    "topic": _make_topic_heading(seg["text"], len(discussion_points)),
                    "detail": seg["text"],
                }
            )
            if len(discussion_points) >= 5:
                break

    # Summary text respecting Short vs Detailed AI Preference
    if segments:
        max_segs = 2 if summary_length == "short" else 6
        snippet = " ".join(s["text"] for s in segments[:max_segs])
        max_len = 240 if summary_length == "short" else 620
        if len(snippet) > max_len:
            snippet = snippet[: max_len - 3].rsplit(" ", 1)[0] + "..."
        summary = (
            f'Executive Summary for "{title}" ({len(participants)} speaker(s), '
            f"{len(decisions)} decision(s), {len(tasks)} action item(s)): {snippet}"
        )
    else:
        size_mb = f"{file_size_bytes / (1024 * 1024):.2f} MB" if file_size_bytes else "uploaded"
        summary = (
            f'Saved and indexed "{title}" ({file_name}, {size_mb}, duration {duration_label}). '
            f"Real audio/video playback is ready on the Meeting Details page. "
            f"For automatic cloud AI speech-to-text on pre-recorded audio/video files, add a free "
            f"GEMINI_API_KEY or GROQ_API_KEY in backend/.env — or use Start Live Recording for "
            f"instant browser voice-to-text transcription with zero API key."
        )
        discussion_points = [
            {
                "time": "00:00",
                "seconds": 0,
                "topic": "Media File Uploaded & Ready for Playback",
                "detail": f'Stored "{file_name}" ({size_mb}) on Clario backend for synchronized playback.',
            },
            {
                "time": "00:15",
                "seconds": 15,
                "topic": "Editable Notes & Action Items Initialized",
                "detail": f'Summary document and follow-up tracking created for "{title}".',
            },
        ]
        segments = [
            {
                "time": "00:00",
                "seconds": 0,
                "speaker": participants[0],
                "text": (
                    f'Audio/video file "{file_name}" is stored and ready to play. '
                    "Add GEMINI_API_KEY or GROQ_API_KEY in backend/.env to transcribe pre-recorded audio automatically, "
                    "or paste meeting notes in the Import modal."
                ),
            }
        ]
        engine = "metadata-only"

    return {
        "engine": engine,
        "participants": participants,
        "summary": summary,
        "discussionPoints": discussion_points,
        "decisions": decisions[:8],
        "tasks": tasks[:12],
        "transcript": segments,
    }


async def _try_groq_whisper_transcribe(file_path: Path) -> str | None:
    """Optional free-tier Groq Whisper speech-to-text transcription for audio/video files."""
    api_key = settings.GROQ_API_KEY.strip()
    if not api_key or not file_path.exists():
        return None
    file_bytes = file_path.read_bytes()
    if len(file_bytes) > 25 * 1024 * 1024:
        logger.warning("File exceeds Groq Whisper 25MB limit.")
        return None

    mime_type, _ = mimetypes.guess_type(str(file_path))
    mime_type = mime_type or "audio/mpeg"
    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data={"model": settings.GROQ_WHISPER_MODEL, "response_format": "verbose_json"},
                files={"file": (file_path.name, file_bytes, mime_type)},
            )
            resp.raise_for_status()
            data = resp.json()
            segs = data.get("segments") or []
            if segs:
                lines = []
                for s in segs:
                    sec = int(s.get("start", 0))
                    mm, ss = divmod(sec, 60)
                    txt = str(s.get("text", "")).strip()
                    if txt:
                        lines.append(f"[{mm:02d}:{ss:02d}] Speaker 1: {txt}")
                if lines:
                    return "\n".join(lines)
            return str(data.get("text", "")).strip() or None
    except Exception as exc:
        logger.warning("Groq Whisper transcription failed (%s).", exc)
        return None


def _try_local_faster_whisper_transcribe(file_path: Path) -> str | None:
    """Optional offline local transcription if faster-whisper is installed on the machine."""
    if not file_path.exists():
        return None
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except Exception:
        return None
    try:
        model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
        segments_iter, _ = model.transcribe(str(file_path))
        lines = []
        for seg in segments_iter:
            sec = max(0, int(seg.start))
            mm, ss = divmod(sec, 60)
            txt = seg.text.strip()
            if txt:
                lines.append(f"[{mm:02d}:{ss:02d}] Speaker 1: {txt}")
        return "\n".join(lines) if lines else None
    except Exception as exc:
        logger.warning("Local faster-whisper transcription failed (%s).", exc)
        return None


async def _try_gemini_extract(
    *,
    title: str,
    file_path: Path | None,
    raw_text: str | None,
    ai_prefs: dict[str, Any],
) -> dict[str, Any] | None:
    """Optional live Gemini 2.5 Flash multimodal audio/video/text extraction via REST API."""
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
        if len(file_bytes) > 19 * 1024 * 1024:
            logger.warning("File too large for inline Gemini REST call; skipping inline upload.")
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
        async with httpx.AsyncClient(timeout=90.0) as client:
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
            parsed["engine"] = "gemini"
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
    live_transcript: str | None = None,
    owner_name: str = "Host",
    duration_label: str = "01:00",
    file_size_bytes: int = 0,
) -> dict[str, Any]:
    """Run real speech-to-text + AI/NLP extraction (Live Speech, Transcript file, Gemini, Groq Whisper, or local Whisper)."""
    prefs = ai_prefs or {
        "summaryLength": "detailed",
        "autoTaskExtraction": True,
        "speakerIdentification": True,
    }

    raw_text: str | None = None
    engine = "nlp"
    ext = Path(file_name).suffix.lower()

    if live_transcript and live_transcript.strip():
        raw_text = live_transcript.strip()
        engine = "live-speech"
    elif file_path and file_path.exists() and ext in {".txt", ".vtt", ".srt", ".md"}:
        raw_text = file_path.read_text(encoding="utf-8", errors="ignore")
        engine = "transcript-file"

    # Try Gemini directly (handles both raw_text and binary audio/video)
    gemini_result = await _try_gemini_extract(
        title=title,
        file_path=file_path,
        raw_text=raw_text,
        ai_prefs=prefs,
    )
    if gemini_result:
        return gemini_result

    # For binary audio/video without live transcript or Gemini key, try Groq Whisper -> local faster-whisper
    if not raw_text and file_path and file_path.exists():
        groq_text = await _try_groq_whisper_transcribe(file_path)
        if groq_text:
            raw_text = groq_text
            engine = "groq-whisper"
        else:
            local_text = _try_local_faster_whisper_transcribe(file_path)
            if local_text:
                raw_text = local_text
                engine = "local-whisper"

    segments = (
        parse_text_transcript(
            raw_text,
            speaker_id_enabled=prefs.get("speakerIdentification", True),
            default_speaker=owner_name or "Speaker 1",
        )
        if raw_text
        else []
    )
    return _deterministic_nlp_extract(
        title=title,
        file_name=file_name,
        segments=segments,
        ai_prefs=prefs,
        owner_name=owner_name,
        duration_label=duration_label,
        file_size_bytes=file_size_bytes,
        engine=engine,
    )
