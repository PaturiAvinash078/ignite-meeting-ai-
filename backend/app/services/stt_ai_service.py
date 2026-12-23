import mimetypes
from pathlib import Path
from typing import Any

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class STTApiError(Exception):
    """Structured error for STT.ai API failures, auth issues, or free-tier quota limits."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _fmt_mmss(total_seconds: int | float) -> str:
    sec = max(0, int(total_seconds))
    hrs, rem = divmod(sec, 3600)
    mins, s = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{s:02d}"
    return f"{mins:02d}:{s:02d}"


def _extract_error_message(resp: httpx.Response) -> str:
    try:
        payload = resp.json()
        if isinstance(payload, dict):
            for key in ("detail", "message", "error"):
                val = payload.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()
                if isinstance(val, dict) and isinstance(val.get("message"), str):
                    return val["message"].strip()
    except Exception:
        pass
    return (resp.text or "").strip()[:240]


def _raise_for_stt_status(resp: httpx.Response, stage: str) -> None:
    if resp.is_success:
        return
    api_msg = _extract_error_message(resp)
    code = resp.status_code
    if code == 401:
        raise STTApiError(
            401,
            "Invalid STT_API_KEY. Please check your STT_API_KEY in Vercel Environment Variables or backend/.env.",
        )
    if code in (402, 429):
        raise STTApiError(
            429,
            api_msg
            or "STT.ai free usage limit or rate limit reached. Please check your STT.ai credits/quota and try again.",
        )
    if code == 413:
        raise STTApiError(
            413,
            "Audio file is too large for the STT.ai API limit. Please upload a smaller recording.",
        )
    if code in (400, 422):
        raise STTApiError(
            400,
            api_msg or f"STT.ai rejected the audio request during {stage}.",
        )
    raise STTApiError(
        502,
        api_msg or f"STT.ai API error ({code}) during {stage}. Please try again shortly.",
    )


def _clean_api_key() -> str:
    raw = (settings.STT_API_KEY or "").strip().strip('"').strip("'")
    if raw.lower().startswith("bearer "):
        raw = raw[7:].strip()
    return raw


def is_stt_ai_configured() -> bool:
    return bool(_clean_api_key())


async def transcribe_with_stt_ai(
    file_path: Path,
    file_name: str,
    speaker_id_enabled: bool = True,
    language: str = "auto",
) -> dict[str, Any]:
    """Send uploaded/recorded audio to POST https://api.stt.ai/v1/transcribe using Whisper Large V3 Turbo."""
    api_key = _clean_api_key()
    if not api_key:
        raise STTApiError(503, "STT_API_KEY is not configured in environment variables.")
    if not file_path.exists():
        raise STTApiError(404, "Uploaded audio file could not be found on backend storage.")

    base_url = (settings.STT_API_BASE_URL or "https://api.stt.ai").rstrip("/")
    url = f"{base_url}/v1/transcribe"
    model_name = (settings.STT_MODEL or "large-v3-turbo").strip()

    mime_type, _ = mimetypes.guess_type(file_name or str(file_path))
    if not mime_type:
        ext = Path(file_name or str(file_path)).suffix.lower()
        mime_map = {
            ".mp3": "audio/mpeg",
            ".wav": "audio/wav",
            ".m4a": "audio/mp4",
            ".ogg": "audio/ogg",
            ".webm": "audio/webm",
            ".mp4": "video/mp4",
            ".mov": "video/quicktime",
        }
        mime_type = mime_map.get(ext, "audio/mpeg")

    file_bytes = file_path.read_bytes()
    stt_lang = language if language in {"en", "te", "hi"} else "auto"
    form_data = {
        "model": model_name,
        "language": stt_lang,
        "diarize": "true" if speaker_id_enabled else "false",
    }

    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {api_key}"},
                data=form_data,
                files={"file": (Path(file_name).name, file_bytes, mime_type)},
            )
    except httpx.TimeoutException as exc:
        raise STTApiError(
            504,
            "STT.ai transcription timed out while processing the recording. Please try a shorter clip or retry.",
        ) from exc
    except httpx.HTTPError as exc:
        logger.warning("STT.ai network error during transcription: %s", exc)
        raise STTApiError(
            502,
            "Could not reach STT.ai API (https://api.stt.ai). Check your internet connection and retry.",
        ) from exc

    _raise_for_stt_status(resp, stage="transcription")

    try:
        data = resp.json()
    except Exception as exc:
        raise STTApiError(502, "Received an invalid response from STT.ai transcription endpoint.") from exc

    if data.get("no_speech") is True:
        raise STTApiError(
            422,
            str(data.get("message") or "No speech detected in this audio recording. Please upload a clearer recording."),
        )

    full_text = str(data.get("text") or "").strip()
    raw_segments = data.get("segments") or []
    duration_sec = max(1, int(round(float(data.get("duration") or 0)))) if data.get("duration") else 0

    segments: list[dict[str, Any]] = []
    for seg in raw_segments:
        if not isinstance(seg, dict):
            continue
        seg_text = str(seg.get("text") or "").strip()
        if not seg_text:
            continue
        start_sec = max(0, int(round(float(seg.get("start") or 0))))
        raw_speaker = str(seg.get("speaker") or "").strip()
        speaker_label = (
            raw_speaker
            if (speaker_id_enabled and raw_speaker)
            else ("Speaker 1" if speaker_id_enabled else "Participant")
        )
        segments.append(
            {
                "time": _fmt_mmss(start_sec),
                "seconds": start_sec,
                "speaker": speaker_label,
                "text": seg_text,
            }
        )

    if not full_text and segments:
        full_text = " ".join(s["text"] for s in segments)

    if not full_text and not segments:
        raise STTApiError(
            422,
            "STT.ai returned an empty transcript. Ensure the recording contains audible speech.",
        )

    return {
        "text": full_text,
        "language": str(data.get("language") or "en"),
        "duration_seconds": duration_sec,
        "duration_label": _fmt_mmss(duration_sec) if duration_sec else "",
        "segments": segments,
    }


async def summarize_with_stt_ai(
    transcript_text: str,
    style: str = "brief",
) -> str:
    """Send transcript to POST https://api.stt.ai/v1/summarize and return real AI summary."""
    api_key = _clean_api_key()
    if not api_key:
        raise STTApiError(503, "STT_API_KEY is not configured in environment variables.")

    cleaned = (transcript_text or "").strip()
    if not cleaned:
        raise STTApiError(422, "Cannot summarize an empty transcript.")

    base_url = (settings.STT_API_BASE_URL or "https://api.stt.ai").rstrip("/")
    url = f"{base_url}/v1/summarize"

    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "text": cleaned,
                    "style": style,
                },
            )
    except httpx.TimeoutException as exc:
        raise STTApiError(504, "STT.ai summarization timed out. Please try again.") from exc
    except httpx.HTTPError as exc:
        logger.warning("STT.ai network error during summarization: %s", exc)
        raise STTApiError(502, "Could not reach STT.ai summarization endpoint.") from exc

    _raise_for_stt_status(resp, stage="summarization")

    try:
        data = resp.json()
    except Exception as exc:
        raise STTApiError(502, "Received an invalid JSON response from STT.ai summarization endpoint.") from exc

    summary = str(data.get("summary") or data.get("text") or "").strip()
    if not summary:
        raise STTApiError(502, "STT.ai summarization endpoint returned an empty summary.")
    return summary
