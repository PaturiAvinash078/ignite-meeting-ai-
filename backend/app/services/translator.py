import re
from typing import Any

import httpx

from app.core.config import settings
from app.core.logging import get_logger
from app.services.stt_ai_service import _clean_api_key, is_stt_ai_configured

logger = get_logger(__name__)

LANG_NAMES = {
    "en": "English",
    "te": "Telugu (తెలుగు)",
    "hi": "Hindi (हिन्दी)",
    "mixed": "Mixed (English / Telugu / Hindi)",
    "auto": "Auto-Detected",
}


def detect_languages_in_text(text: str, whisper_lang: str = "") -> tuple[str, str]:
    """Detect whether text is English, Telugu, Hindi, or a code-switched mix."""
    sample = (text or "").strip()
    telugu_chars = len(re.findall(r"[\u0C00-\u0C7F]", sample))
    hindi_chars = len(re.findall(r"[\u0900-\u097F]", sample))
    latin_chars = len(re.findall(r"[A-Za-z]", sample))

    langs: list[str] = []
    if telugu_chars >= 6:
        langs.append("Telugu")
    if hindi_chars >= 6:
        langs.append("Hindi")
    if latin_chars >= 20:
        langs.append("English")

    if len(langs) >= 2:
        return "mixed", f"Mixed ({' + '.join(langs)})"
    if telugu_chars >= 6:
        return "te", LANG_NAMES["te"]
    if hindi_chars >= 6:
        return "hi", LANG_NAMES["hi"]

    wl = (whisper_lang or "").strip().lower()
    if wl in LANG_NAMES:
        return wl, LANG_NAMES[wl]
    if wl:
        return wl, wl.upper()
    return "en", LANG_NAMES["en"]


async def _translate_batch_via_stt_ai(texts: list[str], target: str = "en") -> list[str] | None:
    if not is_stt_ai_configured():
        return None
    api_key = _clean_api_key()
    base_url = (settings.STT_API_BASE_URL or "https://api.stt.ai").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{base_url}/v1/translate",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={"texts": texts, "target": target, "source": "auto"},
            )
            if not resp.is_success:
                return None
            data = resp.json()
            items = data.get("translations") or []
            if len(items) == len(texts):
                return [str(it.get("translated_text") or orig) for it, orig in zip(items, texts)]
    except Exception as exc:
        logger.warning("STT.ai translate fallback triggered (%s).", exc)
    return None


async def _translate_single_gtx(client: httpx.AsyncClient, text: str, target: str = "en") -> str:
    cleaned = (text or "").strip()
    if not cleaned:
        return ""
    try:
        resp = await client.get(
            "https://translate.googleapis.com/translate_a/single",
            params={
                "client": "gtx",
                "sl": "auto",
                "tl": target,
                "dt": "t",
                "q": cleaned[:4500],
            },
        )
        if resp.is_success:
            data = resp.json()
            if isinstance(data, list) and data and isinstance(data[0], list):
                joined = "".join(str(part[0]) for part in data[0] if part and part[0])
                if joined.strip():
                    return joined.strip()
    except Exception as exc:
        logger.warning("GTX translate error (%s).", exc)
    return cleaned


async def translate_texts_to_english(texts: list[str]) -> list[str]:
    """Translate a list of strings (Telugu/Hindi/Mixed/etc.) into English cleanly."""
    if not texts:
        return []

    non_empty_indices = [i for i, t in enumerate(texts) if (t or "").strip()]
    if not non_empty_indices:
        return list(texts)

    to_translate = [texts[i] for i in non_empty_indices]

    # 1. Try STT.ai /v1/translate when configured
    stt_out = await _translate_batch_via_stt_ai(to_translate, target="en")
    if stt_out and len(stt_out) == len(to_translate):
        result = list(texts)
        for idx, translated in zip(non_empty_indices, stt_out):
            result[idx] = translated
        return result

    # 2. Batch via free multilingual translator (handles Telugu, Hindi, mixed code-switching cleanly)
    out = list(texts)
    # Chunk multiple short lines with a safe delimiter to minimize HTTP calls & maximize speed
    sep = "\n[[[CLARIO_SEP]]]\n"
    batch_indices: list[int] = []
    batch_parts: list[str] = []
    batch_len = 0

    async with httpx.AsyncClient(timeout=30.0) as client:
        async def flush_batch() -> None:
            nonlocal batch_indices, batch_parts, batch_len
            if not batch_indices:
                return
            combined = sep.join(batch_parts)
            translated_block = await _translate_single_gtx(client, combined, target="en")
            split_parts = [p.strip() for p in translated_block.split("[[[CLARIO_SEP]]]")]
            if len(split_parts) == len(batch_indices):
                for b_idx, tr_text in zip(batch_indices, split_parts):
                    out[b_idx] = tr_text or texts[b_idx]
            else:
                # Fallback to individual calls if delimiter was altered
                for b_idx in batch_indices:
                    out[b_idx] = await _translate_single_gtx(client, texts[b_idx], target="en")
            batch_indices = []
            batch_parts = []
            batch_len = 0

        for idx in non_empty_indices:
            piece = texts[idx].strip()
            if batch_parts and batch_len + len(piece) + len(sep) > 3500:
                await flush_batch()
            batch_indices.append(idx)
            batch_parts.append(piece)
            batch_len += len(piece) + len(sep)
        await flush_batch()

    return out


async def translate_meeting_payload_to_english(meeting_dict: dict[str, Any]) -> dict[str, Any]:
    """Translate summary, summaryPoints, discussionPoints, decisions, aiSuggestedDecisions, suggestedTasks, and transcript into English."""
    texts: list[str] = []
    slots: list[tuple[str, int, str]] = []

    def add(section: str, idx: int, field: str, value: str) -> None:
        if value and value.strip():
            slots.append((section, idx, field))
            texts.append(value.strip())

    add("root", 0, "summary", meeting_dict.get("summary") or "")

    summary_points = [dict(x) for x in (meeting_dict.get("summaryPoints") or [])]
    for i, sp in enumerate(summary_points):
        add("summaryPoints", i, "point", sp.get("point") or "")

    discussion_points = [dict(x) for x in (meeting_dict.get("discussionPoints") or [])]
    for i, dp in enumerate(discussion_points):
        add("discussionPoints", i, "topic", dp.get("topic") or "")
        add("discussionPoints", i, "detail", dp.get("detail") or "")

    decisions = [dict(x) for x in (meeting_dict.get("decisions") or [])]
    for i, d in enumerate(decisions):
        add("decisions", i, "text", d.get("text") or "")

    ai_decisions = [dict(x) for x in (meeting_dict.get("aiSuggestedDecisions") or [])]
    for i, d in enumerate(ai_decisions):
        add("aiSuggestedDecisions", i, "text", d.get("text") or "")

    suggested_tasks = [dict(x) for x in (meeting_dict.get("suggestedTasks") or [])]
    for i, t in enumerate(suggested_tasks):
        add("suggestedTasks", i, "title", t.get("title") or "")

    transcript = [dict(x) for x in (meeting_dict.get("transcript") or [])]
    for i, tr in enumerate(transcript):
        add("transcript", i, "text", tr.get("text") or "")

    translated = await translate_texts_to_english(texts)

    result_summary = meeting_dict.get("summary") or ""
    for (section, idx, field), val in zip(slots, translated):
        if section == "root" and field == "summary":
            result_summary = val
        elif section == "summaryPoints":
            summary_points[idx][field] = val
        elif section == "discussionPoints":
            discussion_points[idx][field] = val
        elif section == "decisions":
            decisions[idx][field] = val
        elif section == "aiSuggestedDecisions":
            ai_decisions[idx][field] = val
        elif section == "suggestedTasks":
            suggested_tasks[idx][field] = val
        elif section == "transcript":
            transcript[idx][field] = val

    return {
        "language": "en",
        "languageLabel": "English (Translated)",
        "summary": result_summary,
        "summaryPoints": summary_points,
        "discussionPoints": discussion_points,
        "decisions": decisions,
        "aiSuggestedDecisions": ai_decisions,
        "suggestedTasks": suggested_tasks,
        "transcript": transcript,
    }
