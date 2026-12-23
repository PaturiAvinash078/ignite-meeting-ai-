import asyncio
import base64
import json
import math
import mimetypes
import re
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from uuid import uuid4

import httpx

from app.core.config import IS_VERCEL, settings
from app.core.logging import get_logger
from app.services.diarizer import assign_speakers_by_voice, preprocess_noisy_audio
from app.services.stt_ai_service import (
    STTApiError,
    is_stt_ai_configured,
    summarize_with_stt_ai,
    transcribe_with_stt_ai,
)
from app.services.translator import detect_languages_in_text

logger = get_logger(__name__)

_WHISPER_MODEL: Any = None
_STOP_WORDS = {
    "the", "and", "that", "this", "with", "for", "from", "have", "will", "should",
    "need", "about", "going", "just", "like", "your", "their", "there", "here",
    "what", "when", "where", "which", "would", "could", "been", "were", "they",
    "them", "then", "than", "also", "into", "some", "more", "very", "yeah", "okay",
    "well", "right", "know", "think", "really", "actually", "basically", "mean",
    "want", "make", "said", "says", "doing", "done", "does", "did", "not", "are",
    "was", "but", "you", "our", "out", "all", "can", "had", "has", "its", "one",
    "two", "how", "who", "why", "let", "get", "got", "see", "now", "way",
}


def _offset_iso(days: int) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def _format_short_date(iso_str: str) -> str:
    try:
        y, m, d = [int(x) for x in iso_str.split("-")]
        dt = date(y, m, d)
        return dt.strftime("%b %d, %Y")
    except Exception:
        return iso_str or "Upcoming"


def _fmt_mmss(total_seconds: int | float) -> str:
    sec = max(0, int(total_seconds))
    hrs, rem = divmod(sec, 3600)
    mins, s = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{s:02d}"
    return f"{mins:02d}:{s:02d}"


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
                current_time = _fmt_mmss(current_sec)
                explicit_ts = True
            continue

        inline_ts = re.match(r"^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)$", line)
        if inline_ts:
            current_sec = _parse_timestamp_seconds(inline_ts.group(1))
            current_time = _fmt_mmss(current_sec)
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
                current_time = _fmt_mmss(est_sec)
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
    ]

    summary_pts = payload.get("summaryPoints") or []
    if summary_pts:
        lines.append("")
        lines.append("Key Timestamped Summary Points:")
        for sp in summary_pts:
            lines.append(f"  * [{sp.get('time', '00:00')}] {sp.get('point', '')}")

    lines.extend(["", "2. KEY DISCUSSION POINTS", "--------------------------------------------------"])
    for pt in payload.get("discussionPoints") or []:
        lines.append(
            f"- [{pt.get('time', '00:00')}] {pt.get('topic', 'Topic')}: {pt.get('detail', '')}"
        )

    lines.extend(["", "3. IMPORTANT DECISIONS", "--------------------------------------------------"])
    decisions = payload.get("decisions") or []
    if decisions:
        for idx, dec in enumerate(decisions, start=1):
            lines.append(
                f"{idx}. {dec.get('text', '')} (Owner: {dec.get('owner', 'Team')} • {dec.get('time', '00:00')})"
            )
    else:
        lines.append("No manual decisions recorded yet.")

    ai_decs = payload.get("aiSuggestedDecisions") or []
    if ai_decs:
        lines.append("")
        lines.append("AI Suggested Decisions:")
        for dec in ai_decs:
            lines.append(f"  - [{dec.get('time', '00:00')}] {dec.get('text', '')}")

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
    """Only assign a task when a responsible person is clearly stated; otherwise leave Unassigned."""
    if not speaker_id:
        return "Unassigned"
    m = re.search(r"\b(?:assign(?:ed)?\s+to|for|owner\s*:?)\s+([A-Z][a-z]{2,18})\b", text)
    if m and m.group(1).lower() not in {"the", "this", "that", "today", "tomorrow", "friday", "team"}:
        return m.group(1)
    m2 = re.match(
        r"^(?:hey\s+|hi\s+)?([A-Z][a-z]{2,18})[,\s]+(?:will|should|needs?\s+to|must|can\s+you|please)\b",
        text.strip(),
    )
    if m2 and m2.group(1).lower() not in {
        "we", "they", "this", "that", "there", "please", "team", "everyone", "someone", "anybody",
    }:
        return m2.group(1)
    # First-person promise ("I will..." / "I'll...") only assigns if speaker is a real named person
    generic_speakers = {"", "speaker", "speaker 1", "speaker 2", "participant", "host", "unassigned", "team"}
    if re.search(r"\b(i'?ll|i will)\b", text, re.IGNORECASE):
        if fallback_speaker and fallback_speaker.strip().lower() not in generic_speakers:
            return fallback_speaker.strip()
    return "Unassigned"


def _detect_deadline(lower_text: str) -> tuple[str, str]:
    iso_match = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", lower_text)
    if iso_match:
        return iso_match.group(1), "Important"
    if any(
        k in lower_text
        for k in (
            "today", "tonight", "asap", "urgent", "critical", "immediately", "blocking",
            "ఈరోజు", "ఇప్పుడు", "అత్యవసరం", "आज", "तुरंत", "जरूरी",
        )
    ):
        return _offset_iso(0), "Urgent"
    if any(k in lower_text for k in ("tomorrow", "రేపు", "कल")):
        return _offset_iso(1), "Important"
    if any(k in lower_text for k in ("next week", "వచ్చే వారం", "अगले हफ्ते")):
        return _offset_iso(7), "Medium"
    if any(k in lower_text for k in ("friday", "deadline", "important", "ముఖ్యమైన", "महत्वपूर्ण")):
        return _offset_iso(2), "Important"
    return _offset_iso(2), "Medium"


def _tokenize_unicode(text: str) -> list[str]:
    """Extract English, Telugu, and Hindi words cleanly."""
    return [
        w.lower()
        for w in re.findall(r"[\w\u0900-\u097F\u0C00-\u0C7F]{2,}", text, flags=re.UNICODE)
        if not w.isdigit() and w.lower() not in _STOP_WORDS
    ]


def _make_topic_heading(text: str, idx: int) -> str:
    words = [w.strip(".,!?;:\"'()।") for w in text.split() if len(w.strip(".,!?;:\"'()।")) >= 2]
    keywords = [
        (w.capitalize() if w.isascii() else w)
        for w in words
        if w.lower() not in _STOP_WORDS
    ][:4]
    if keywords:
        return " ".join(keywords)
    return f"Key Point {idx + 1}"


def _extract_salient_summary_points(
    segments: list[dict[str, Any]],
    summary_length: str = "detailed",
) -> list[dict[str, Any]]:
    """Analyze the entire multilingual transcript (EN/TE/HI) and pick timestamped summary points."""
    if not segments:
        return []

    target_count = 4 if summary_length == "short" else 7
    word_freq: Counter[str] = Counter()
    for seg in segments:
        for tok in _tokenize_unicode(seg["text"]):
            word_freq[tok] += 1

    signal_re = re.compile(
        r"(decided|agreed|important|key|goal|plan|launch|deadline|budget|issue|problem|solution|will|must|should|need to|summary|conclusion|next step|update|feature|demo|project|client|team|finish|complete|"
        r"నిర్ణయ|ముఖ్య|చేయాలి|చేస్తా|పని|ప్రాజెక్ట్|రేపు|ఈరోజు|ప్లాన్|సమస్య|పరిష్కారం|"
        r"तय|निर्णय|महत्वपूर्ण|करना|करेंगे|करूंगा|काम|प्रोजेक्ट|कल|आज|योजना|समस्या|समाधान)",
        re.IGNORECASE,
    )

    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, seg in enumerate(segments):
        text = seg["text"].strip()
        if len(text) < 8:
            continue
        tokens = _tokenize_unicode(text)
        tf_score = sum(math.log1p(word_freq[t]) for t in set(tokens)) / max(1.0, math.sqrt(len(tokens) + 1))
        signal_boost = 1.8 if signal_re.search(text) else 0.0
        length_bonus = 0.6 if 20 <= len(text) <= 220 else 0.1
        scored.append((tf_score + signal_boost + length_bonus, idx, seg))

    if not scored:
        return [
            {
                "point": seg["text"].strip(),
                "time": seg["time"],
                "seconds": seg["seconds"],
                "speaker": seg["speaker"],
                "quote": seg["text"].strip(),
            }
            for seg in segments[:target_count]
        ]

    # Spread picks across equal chronological buckets so beginning, middle, and end are all represented!
    num_buckets = min(target_count, len(scored))
    bucket_size = max(1, math.ceil(len(segments) / num_buckets))
    chosen_indices: set[int] = set()
    selected: list[tuple[int, dict[str, Any]]] = []

    for b in range(num_buckets):
        start_i = b * bucket_size
        end_i = (b + 1) * bucket_size
        bucket_candidates = [item for item in scored if start_i <= item[1] < end_i]
        if bucket_candidates:
            best = max(bucket_candidates, key=lambda x: x[0])
            if best[1] not in chosen_indices:
                chosen_indices.add(best[1])
                selected.append((best[1], best[2]))

    # Top up if needed
    if len(selected) < min(target_count, len(scored)):
        for _, idx, seg in sorted(scored, key=lambda x: x[0], reverse=True):
            if idx not in chosen_indices:
                chosen_indices.add(idx)
                selected.append((idx, seg))
            if len(selected) >= min(target_count, len(scored)):
                break

    selected.sort(key=lambda x: x[0])
    points: list[dict[str, Any]] = []
    for seg_idx, seg in selected:
        clean_pt = seg["text"].strip()
        # If Whisper split a sentence across consecutive chunks, join the continuation cleanly
        if (
            clean_pt
            and clean_pt[-1] not in ".!?"
            and seg_idx + 1 < len(segments)
            and (segments[seg_idx + 1]["seconds"] - seg["seconds"]) <= 10
        ):
            next_txt = segments[seg_idx + 1]["text"].strip()
            if next_txt:
                clean_pt = f"{clean_pt} {next_txt}"
        if clean_pt and clean_pt[-1] not in ".!?":
            clean_pt += "."
        points.append(
            {
                "point": clean_pt,
                "time": seg["time"],
                "seconds": seg["seconds"],
                "speaker": seg["speaker"],
                "quote": clean_pt,
            }
        )
    return points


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

    # 1. Timestamped AI Summary Points (linked directly to exact audio moments!)
    summary_points = _extract_salient_summary_points(segments, summary_length=summary_length)

    # 2. Key Discussion Points — scannable bullet points derived directly from the AI summary
    discussion_points: list[dict[str, Any]] = []
    for idx, sp in enumerate(summary_points):
        discussion_points.append(
            {
                "time": sp["time"],
                "seconds": sp["seconds"],
                "topic": _make_topic_heading(sp["point"], idx),
                "detail": sp["point"],
            }
        )

    # 3. AI Suggested Decisions (Multilingual EN + TE + HI)
    decision_re = re.compile(
        r"(decided|decide|agreed|agree|approved|approve|confirmed|confirm|let'?s|we will go with|finalized|finalize|concluded|selected|chosen|plan to|will use|going with|"
        r"నిర్ణయించ|అంగీకరించ|ఫైనల్|ఖరారు|ఎంచుకు|"
        r"तय किया|निर्णय|सहमत|मंजूर|फाइनल|चुन लिया)",
        re.IGNORECASE,
    )
    ai_suggested_decisions: list[dict[str, Any]] = []
    seen_decs: set[str] = set()
    for seg in segments:
        if decision_re.search(seg["text"]):
            key = seg["text"].strip().lower()
            if key in seen_decs:
                continue
            seen_decs.add(key)
            ai_suggested_decisions.append(
                {
                    "text": seg["text"].strip(),
                    "owner": seg["speaker"],
                    "time": seg["time"],
                    "seconds": seg["seconds"],
                }
            )
    if not ai_suggested_decisions and summary_points:
        for sp in summary_points[:3]:
            ai_suggested_decisions.append(
                {
                    "text": sp["point"],
                    "owner": sp.get("speaker") or participants[0],
                    "time": sp["time"],
                    "seconds": sp["seconds"],
                }
            )

    # 4. Action item / task extraction (Multilingual EN + TE + HI)
    task_re = re.compile(
        r"(i'?ll|i will|we'?ll|we will|please|need to|needs to|must|should|assign|by tomorrow|by friday|by today|action item|todo|task|fix|deploy|send|prepare|review|complete|share|build|create|update|schedule|submit|check|finish|implement|test|design|"
        r"చేయాలి|చేస్తాను|చేద్దాం|పంపాలి|పూర్తి చేయ|తయారు చేయ|చెక్ చేయ|పని|"
        r"करना है|करूंगा|करेंगे|भेजना|पूरा कर|तैयार कर|चेक कर|काम)",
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
                        "id": f"sug-{uuid4().hex[:10]}",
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
        if not tasks and segments:
            due_iso = _offset_iso(1)
            tasks.append(
                {
                    "id": f"sug-{uuid4().hex[:10]}",
                    "title": f'Review and follow up on "{title}"',
                    "description": f"Review key discussion points captured from {file_name}.",
                    "assignee": "Unassigned",
                    "priority": "Medium",
                    "status": "Pending",
                    "dueIso": due_iso,
                    "dueDate": _format_short_date(due_iso),
                    "sourceQuote": segments[0]["text"],
                    "sourceTime": segments[0]["time"],
                }
            )

    # 5. Executive Summary written cleanly in the spoken language
    full_joined_text = " ".join(s["text"] for s in segments)
    lang_code, lang_label = detect_languages_in_text(full_joined_text)
    if summary_points:
        max_pts = 2 if summary_length == "short" else 4
        combined = " ".join(sp["point"] for sp in summary_points[:max_pts])
        max_len = 320 if summary_length == "short" else 760
        if len(combined) > max_len:
            combined = combined[: max_len - 3].rsplit(" ", 1)[0] + "..."
        if lang_code == "en":
            summary = (
                f'AI Analysis of "{title}" ({len(participants)} speaker(s), '
                f"{len(summary_points)} key takeaway(s), {len(tasks)} suggested task(s)): {combined}"
            )
        else:
            # Keep summary directly in the spoken Telugu / Hindi / Mixed language!
            summary = combined
    else:
        size_mb = f"{file_size_bytes / (1024 * 1024):.2f} MB" if file_size_bytes else "uploaded"
        summary = (
            f'Uploaded "{title}" ({file_name}, {size_mb}, duration {duration_label}). '
            f"No clear speech segments were detected in this file. Verify the audio track contains audible speech "
            f"or click Re-Analyze Audio on Meeting Details."
        )
        summary_points = [
            {
                "point": f'Media file "{file_name}" ({size_mb}) is stored and ready for playback.',
                "time": "00:00",
                "seconds": 0,
                "speaker": participants[0],
                "quote": "",
            }
        ]
        discussion_points = [
            {
                "time": "00:00",
                "seconds": 0,
                "topic": "Media Stored & Ready",
                "detail": f'Audio/video file "{file_name}" is saved for playback.',
            }
        ]
        segments = [
            {
                "time": "00:00",
                "seconds": 0,
                "speaker": participants[0],
                "text": f'No audible speech detected in "{file_name}".',
            }
        ]
        engine = "metadata-only"

    return {
        "engine": engine,
        "language": lang_code,
        "languageLabel": lang_label,
        "participants": participants,
        "summary": summary,
        "summaryPoints": summary_points,
        "discussionPoints": discussion_points,
        # Important Decisions start empty so users write them manually or click "+ Add" on AI Suggestions
        "decisions": [],
        "aiSuggestedDecisions": ai_suggested_decisions[:8],
        # Extracted action items go into suggestedTasks so users can confirm or reject before saving to Tasks
        "suggestedTasks": tasks[:12],
        "tasks": [],
        "transcript": segments,
    }


def _get_whisper_model() -> Any:
    global _WHISPER_MODEL
    if _WHISPER_MODEL is None:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]

        model_name = settings.WHISPER_MODEL.strip() or "small"
        logger.info("Loading local multilingual faster-whisper model '%s' on CPU...", model_name)
        _WHISPER_MODEL = WhisperModel(model_name, device="cpu", compute_type="int8")
    return _WHISPER_MODEL


def _decode_audio_to_16k_mono(file_path: Path) -> Any:
    """Decode any audio/video file (.mp3/.wav/.m4a/.ogg/.mp4/.mov/.webm) to noise-cleaned 16kHz mono float32 ndarray via PyAV."""
    import av  # type: ignore[import-not-found]
    import numpy as np  # type: ignore[import-not-found]

    chunks: list[Any] = []
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
    with av.open(str(file_path)) as container:
        audio_streams = [s for s in container.streams if s.type == "audio"]
        if not audio_streams:
            return None
        stream = audio_streams[0]
        for frame in container.decode(stream):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                if arr.ndim > 1:
                    arr = arr.mean(axis=0)
                chunks.append(arr.astype(np.float32, copy=False))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            if arr.ndim > 1:
                arr = arr.mean(axis=0)
            chunks.append(arr.astype(np.float32, copy=False))

    if not chunks:
        return None
    raw_audio = np.concatenate(chunks)
    return preprocess_noisy_audio(raw_audio)


def _try_local_faster_whisper_transcribe(
    file_path: Path,
    default_speaker: str = "Speaker 1",
    speaker_id_enabled: bool = True,
    language: str = "auto",
) -> tuple[list[dict[str, Any]], int, str] | None:
    """Real offline multilingual (EN/TE/HI/Mixed) speech-to-text + multi-speaker diarization."""
    if not file_path or not file_path.exists():
        return None
    if file_path.stat().st_size < 1024:
        return None
    try:
        audio_array = _decode_audio_to_16k_mono(file_path)
        if audio_array is None or len(audio_array) < 1600:
            return None
        model = _get_whisper_model()

        lang_param = language if language in {"en", "te", "hi"} else None
        prompt_map = {
            "te": "ఇది తెలుగు మరియు ఇంగ్లీష్ లో జరిగే మీటింగ్ సంభాషణ.",
            "hi": "यह हिंदी और इंग्लिश में होने वाली मीटिंग की बातचीत है।",
            "en": "Business and project meeting discussion.",
        }
        initial_prompt = prompt_map.get(
            language,
            "Meeting conversation spoken in English, Telugu (తెలుగు), and Hindi (हिन्दी).",
        )

        segments_iter, info = model.transcribe(
            audio_array,
            language=lang_param,
            task="transcribe",
            beam_size=2,
            condition_on_previous_text=False,
            initial_prompt=initial_prompt,
            vad_filter=True,
            vad_parameters={
                "threshold": 0.35,
                "min_silence_duration_ms": 450,
                "speech_pad_ms": 250,
            },
        )

        parsed_segments: list[dict[str, Any]] = []
        for seg in segments_iter:
            txt = (seg.text or "").strip()
            if not txt:
                continue
            start_sec = max(0, int(seg.start))
            parsed_segments.append(
                {
                    "time": _fmt_mmss(start_sec),
                    "seconds": start_sec,
                    "_start": float(seg.start),
                    "_end": float(seg.end),
                    "speaker": default_speaker if speaker_id_enabled else "Participant",
                    "text": txt,
                }
            )

        if not parsed_segments:
            return None

        # Multi-speaker acoustic voice clustering (Speaker 1, Speaker 2, ...)
        if speaker_id_enabled:
            assign_speakers_by_voice(audio_array, parsed_segments, sr=16000, max_speakers=4)
        for seg in parsed_segments:
            seg.pop("_start", None)
            seg.pop("_end", None)

        detected_dur = max(1, int(round(getattr(info, "duration", 0) or (len(audio_array) / 16000.0))))
        detected_lang = str(getattr(info, "language", "") or lang_param or "en")
        return parsed_segments, detected_dur, detected_lang
    except Exception as exc:
        logger.warning("Local faster-whisper transcription failed (%s).", exc)
        return None


async def _try_groq_whisper_transcribe(
    file_path: Path,
    default_speaker: str = "Speaker 1",
    speaker_id_enabled: bool = True,
    language: str = "auto",
) -> tuple[list[dict[str, Any]], int, str] | None:
    """Optional free-tier Groq Whisper Large V3 Turbo cloud speech-to-text (English/Telugu/Hindi/Mixed)."""
    api_key = settings.GROQ_API_KEY.strip()
    if not api_key or not file_path.exists():
        return None
    file_bytes = file_path.read_bytes()
    if len(file_bytes) > 25 * 1024 * 1024:
        return None

    mime_type, _ = mimetypes.guess_type(str(file_path))
    mime_type = mime_type or "audio/mpeg"
    speaker_label = (default_speaker or "Speaker 1") if speaker_id_enabled else "Participant"
    form_data: dict[str, str] = {
        "model": settings.GROQ_WHISPER_MODEL,
        "response_format": "verbose_json",
        "prompt": "Meeting conversation spoken in English, Telugu (తెలుగు), and Hindi (हिन्दी).",
    }
    if language in {"en", "te", "hi"}:
        form_data["language"] = language

    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data=form_data,
                files={"file": (file_path.name, file_bytes, mime_type)},
            )
            resp.raise_for_status()
            data = resp.json()
            segs = data.get("segments") or []
            parsed: list[dict[str, Any]] = []
            for s in segs:
                sec = max(0, int(s.get("start", 0)))
                txt = str(s.get("text", "")).strip()
                if txt:
                    parsed.append(
                        {
                            "time": _fmt_mmss(sec),
                            "seconds": sec,
                            "speaker": speaker_label,
                            "text": txt,
                        }
                    )
            dur = max(1, int(round(float(data.get("duration") or 0))))
            det_lang = str(data.get("language") or language or "en")
            if parsed:
                return parsed, dur, det_lang
            raw = str(data.get("text", "")).strip()
            if raw:
                return parse_text_transcript(raw, speaker_id_enabled, default_speaker), dur, det_lang
            return None
    except Exception as exc:
        logger.warning("Groq Whisper transcription failed (%s).", exc)
        return None


async def _try_openai_whisper_transcribe(
    file_path: Path,
    default_speaker: str = "Speaker 1",
    speaker_id_enabled: bool = True,
    language: str = "auto",
) -> tuple[list[dict[str, Any]], int, str] | None:
    """Optional cloud OpenAI Whisper speech-to-text when OPENAI_API_KEY is configured."""
    api_key = settings.OPENAI_API_KEY.strip()
    if not api_key or not file_path.exists():
        return None
    file_bytes = file_path.read_bytes()
    if len(file_bytes) > 25 * 1024 * 1024:
        return None

    mime_type, _ = mimetypes.guess_type(str(file_path))
    mime_type = mime_type or "audio/mpeg"
    speaker_label = (default_speaker or "Speaker 1") if speaker_id_enabled else "Participant"
    form_data: dict[str, str] = {
        "model": settings.OPENAI_WHISPER_MODEL or "whisper-1",
        "response_format": "verbose_json",
    }
    if language in {"en", "te", "hi"}:
        form_data["language"] = language

    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data=form_data,
                files={"file": (file_path.name, file_bytes, mime_type)},
            )
            resp.raise_for_status()
            data = resp.json()
            segs = data.get("segments") or []
            parsed: list[dict[str, Any]] = []
            for s in segs:
                sec = max(0, int(s.get("start", 0)))
                txt = str(s.get("text", "")).strip()
                if txt:
                    parsed.append(
                        {
                            "time": _fmt_mmss(sec),
                            "seconds": sec,
                            "speaker": speaker_label,
                            "text": txt,
                        }
                    )
            dur = max(1, int(round(float(data.get("duration") or 0))))
            det_lang = str(data.get("language") or language or "en")
            if parsed:
                return parsed, dur, det_lang
            raw = str(data.get("text", "")).strip()
            if raw:
                return parse_text_transcript(raw, speaker_id_enabled, default_speaker), dur, det_lang
            return None
    except Exception as exc:
        logger.warning("OpenAI Whisper transcription failed (%s).", exc)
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
        '  "summaryPoints": [{"point": "Key takeaway statement", "time": "00:30", "seconds": 30, "speaker": "Speaker 1", "quote": "Exact spoken quote"}],\n'
        '  "discussionPoints": [{"time": "00:30", "seconds": 30, "topic": "Short Bullet Heading", "detail": "Concise bullet detail"}],\n'
        '  "aiSuggestedDecisions": [{"text": "Suggested decision", "owner": "Owner", "time": "01:10", "seconds": 70}],\n'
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
            text_out = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            if text_out.startswith("```"):
                text_out = re.sub(r"^```(?:json)?\s*", "", text_out)
                text_out = re.sub(r"\s*```$", "", text_out)
            parsed = json.loads(text_out)
            for t in parsed.get("tasks") or []:
                due_iso = t.get("dueIso") or _offset_iso(2)
                t["dueIso"] = due_iso
                t["dueDate"] = _format_short_date(due_iso)
                t["status"] = "Pending"
            parsed.setdefault("participants", [])
            parsed.setdefault("summaryPoints", [])
            parsed.setdefault("discussionPoints", [])
            parsed.setdefault("aiSuggestedDecisions", [])
            parsed.setdefault("transcript", [])
            parsed["decisions"] = []
            parsed["engine"] = "gemini"
            return parsed
    except Exception as exc:
        logger.warning("Gemini extraction failed (%s); falling back to cloud/local extractor.", exc)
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
    language: str = "auto",
) -> dict[str, Any]:
    """Full Multilingual (EN/TE/HI/Mixed) Speech-to-Text + Multi-Speaker Diarization + AI Summarization."""
    prefs = ai_prefs or {
        "summaryLength": "detailed",
        "autoTaskExtraction": True,
        "speakerIdentification": True,
    }
    speaker_id = prefs.get("speakerIdentification", True)

    raw_text: str | None = None
    segments: list[dict[str, Any]] = []
    detected_duration_sec: int | None = None
    whisper_lang = "" if language in ("auto", "mixed") else language
    engine = "nlp"
    ext = Path(file_name).suffix.lower()

    if live_transcript and live_transcript.strip():
        raw_text = live_transcript.strip()
        engine = "live-speech"
    elif file_path and file_path.exists() and ext in {".txt", ".vtt", ".srt", ".md"}:
        raw_text = file_path.read_text(encoding="utf-8", errors="ignore")
        engine = "transcript-file"

    # 1. PRIMARY: STT.ai API (Whisper Large V3 Turbo + /v1/summarize)
    if is_stt_ai_configured():
        if not raw_text and file_path and file_path.exists():
            stt_res = await transcribe_with_stt_ai(
                file_path=file_path,
                file_name=file_name,
                speaker_id_enabled=speaker_id,
                language=language,
            )
            raw_text = stt_res["text"]
            segments = stt_res["segments"]
            whisper_lang = stt_res.get("language") or whisper_lang
            if stt_res.get("duration_seconds"):
                detected_duration_sec = int(stt_res["duration_seconds"])
            engine = "stt.ai"

        if not segments and raw_text:
            segments = parse_text_transcript(
                raw_text,
                speaker_id_enabled=speaker_id,
                default_speaker="Speaker 1",
            )

        if not segments and not raw_text:
            raise STTApiError(
                422,
                "No speech could be transcribed from this file. Please upload a clear audio recording.",
            )

        plain_transcript = raw_text or "\n".join(
            f"[{s['time']}] {s['speaker']}: {s['text']}" for s in segments
        )
        stt_summary = await summarize_with_stt_ai(plain_transcript, style="brief")

        result = _deterministic_nlp_extract(
            title=title,
            file_name=file_name,
            segments=segments,
            ai_prefs=prefs,
            owner_name=owner_name,
            duration_label=_fmt_mmss(detected_duration_sec) if detected_duration_sec else duration_label,
            file_size_bytes=file_size_bytes,
            engine="stt.ai",
        )
        result["summary"] = stt_summary
        lang_code, lang_label = detect_languages_in_text(plain_transcript, whisper_lang=whisper_lang)
        result["language"] = lang_code
        result["languageLabel"] = lang_label
        if detected_duration_sec:
            result["detectedDurationSeconds"] = detected_duration_sec
            result["detectedDurationLabel"] = _fmt_mmss(detected_duration_sec)
        return result

    # 2. Fallback when STT_API_KEY is not set: Gemini -> Groq -> Local Offline Multilingual Whisper Small + Diarizer
    gemini_result = await _try_gemini_extract(
        title=title,
        file_path=file_path,
        raw_text=raw_text,
        ai_prefs=prefs,
    )
    if gemini_result:
        gemini_result["suggestedTasks"] = [
            {"id": f"sug-{uuid4().hex[:10]}", **t} for t in (gemini_result.get("tasks") or [])
        ]
        gemini_result["tasks"] = []
        joined = " ".join(s.get("text", "") for s in (gemini_result.get("transcript") or []))
        lc, ll = detect_languages_in_text(joined, whisper_lang=whisper_lang)
        gemini_result["language"] = lc
        gemini_result["languageLabel"] = ll
        return gemini_result

    if not raw_text and file_path and file_path.exists():
        groq_res = await _try_groq_whisper_transcribe(
            file_path,
            default_speaker="Speaker 1",
            speaker_id_enabled=speaker_id,
            language=language,
        )
        if groq_res:
            segments, detected_duration_sec, whisper_lang = groq_res
            engine = "groq-whisper"
        else:
            openai_res = await _try_openai_whisper_transcribe(
                file_path,
                default_speaker="Speaker 1",
                speaker_id_enabled=speaker_id,
                language=language,
            )
            if openai_res:
                segments, detected_duration_sec, whisper_lang = openai_res
                engine = "openai-whisper"
            elif not IS_VERCEL:
                local_res = await asyncio.to_thread(
                    _try_local_faster_whisper_transcribe,
                    file_path,
                    "Speaker 1",
                    speaker_id,
                    language,
                )
                if local_res:
                    segments, detected_duration_sec, whisper_lang = local_res
                    engine = "local-whisper"

    if not segments and raw_text:
        segments = parse_text_transcript(
            raw_text,
            speaker_id_enabled=speaker_id,
            default_speaker=owner_name or "Speaker 1",
        )

    if not segments:
        config_hint = (
            "Configure STT_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY in Vercel Environment Variables "
            "(or use Start Live Recording / paste transcript notes / upload a .VTT, .SRT, or .TXT transcript)."
            if IS_VERCEL
            else "Configure STT_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY in environment settings "
            "or upload a clear MP3/WAV/M4A recording with audible speech."
        )
        raise STTApiError(
            422,
            f"Could not transcribe speech from this recording. {config_hint}",
        )

    result = _deterministic_nlp_extract(
        title=title,
        file_name=file_name,
        segments=segments,
        ai_prefs=prefs,
        owner_name=owner_name,
        duration_label=_fmt_mmss(detected_duration_sec) if detected_duration_sec else duration_label,
        file_size_bytes=file_size_bytes,
        engine=engine,
    )
    joined_text = " ".join(s.get("text", "") for s in segments)
    lang_code, lang_label = detect_languages_in_text(joined_text, whisper_lang=whisper_lang)
    result["language"] = lang_code
    result["languageLabel"] = lang_label
    if detected_duration_sec:
        result["detectedDurationSeconds"] = detected_duration_sec
        result["detectedDurationLabel"] = _fmt_mmss(detected_duration_sec)
    return result
