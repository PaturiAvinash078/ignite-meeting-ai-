import re
from typing import Any

_VTT_TIME_RE = re.compile(
    r"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})"
)
_BRACKET_TIME_RE = re.compile(
    r"^\[?(?:(\d{1,2}):)?(\d{2}):(\d{2})\]?\s*(?:([A-Za-z][A-Za-z0-9 ._-]{0,30}):\s*)?(.+)$"
)
_SPEAKER_LINE_RE = re.compile(r"^([A-Za-z][A-Za-z0-9 ._()/-]{1,35}):\s+(.+)$")


def _to_seconds(hours: str | None, minutes: str, seconds: str) -> int:
    return int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)


def format_seconds(total_seconds: int) -> str:
    sec = max(0, int(total_seconds))
    hrs, rem = divmod(sec, 3600)
    mins, s = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{s:02d}"
    return f"{mins:02d}:{s:02d}"


def parse_transcript_text(raw_text: str, ext: str = "txt") -> list[dict[str, Any]]:
    """Parse VTT, SRT, or plain TXT transcript text into structured lines."""
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return []

    lower_ext = ext.lower().lstrip(".")
    lines = text.split("\n")
    entries: list[dict[str, Any]] = []

    if lower_ext in {"vtt", "srt"} or "-->" in text:
        i = 0
        while i < len(lines):
            line = lines[i].strip()
            match = _VTT_TIME_RE.search(line)
            if not match:
                i += 1
                continue
            start_sec = _to_seconds(match.group(1), match.group(2), match.group(3))
            i += 1
            cue_lines: list[str] = []
            while i < len(lines) and lines[i].strip():
                cue_lines.append(lines[i].strip())
                i += 1
            cue_text = " ".join(cue_lines).strip()
            cue_text = re.sub(r"<[^>]+>", "", cue_text)
            if not cue_text:
                continue
            speaker = "Speaker"
            body = cue_text
            sp_match = _SPEAKER_LINE_RE.match(cue_text)
            if sp_match:
                speaker = sp_match.group(1).strip()
                body = sp_match.group(2).strip()
            entries.append(
                {
                    "time": format_seconds(start_sec),
                    "seconds": start_sec,
                    "speaker": speaker,
                    "text": body,
                }
            )
        if entries:
            return entries

    # Fallback: plain text parsing (with optional [MM:SS] Speaker: text or Speaker: text)
    fallback_sec = 0
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.upper() == "WEBVTT":
            continue
        if line.isdigit():
            continue

        b_match = _BRACKET_TIME_RE.match(line)
        if b_match:
            sec = _to_seconds(b_match.group(1), b_match.group(2), b_match.group(3))
            speaker = (b_match.group(4) or "Speaker").strip()
            body = b_match.group(5).strip()
            entries.append(
                {
                    "time": format_seconds(sec),
                    "seconds": sec,
                    "speaker": speaker,
                    "text": body,
                }
            )
            fallback_sec = sec + 15
            continue

        sp_match = _SPEAKER_LINE_RE.match(line)
        if sp_match:
            entries.append(
                {
                    "time": format_seconds(fallback_sec),
                    "seconds": fallback_sec,
                    "speaker": sp_match.group(1).strip(),
                    "text": sp_match.group(2).strip(),
                }
            )
            fallback_sec += 18
            continue

        # Plain sentence/paragraph line
        entries.append(
            {
                "time": format_seconds(fallback_sec),
                "seconds": fallback_sec,
                "speaker": "Speaker",
                "text": line,
            }
        )
        fallback_sec += 20

    return entries
