import mimetypes
import os
import shutil
import tempfile
from pathlib import Path

import httpx

LEGACY_BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = Path(__file__).resolve().parents[3]
PROJECT_DATABASE_DIR = PROJECT_ROOT / "database"
APP_DATA_DIR = Path(os.environ.get("CLARIO_DATA_DIR") or (Path.home() / ".clario_ai"))


def get_app_data_dir() -> Path:
    """Persistent runtime data directory (cloud-safe in Vercel/Docker)."""
    for candidate in (APP_DATA_DIR, Path(tempfile.gettempdir()) / "clario_ai"):
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            return candidate
        except OSError:
            continue
    return LEGACY_BACKEND_ROOT


def get_default_database_url() -> str:
    # On read-only Vercel serverless, fall back to /tmp if DATABASE_URL (Supabase) is not set
    if os.environ.get("VERCEL"):
        data_dir = get_app_data_dir()
        return f"sqlite:///{(data_dir / 'ignite_meeting_ai.db').as_posix()}"

    # Local project database folder: <PROJECT_ROOT>/database/ignite_meeting_ai.db
    try:
        PROJECT_DATABASE_DIR.mkdir(parents=True, exist_ok=True)
        target_db = PROJECT_DATABASE_DIR / "ignite_meeting_ai.db"
        if not target_db.exists():
            for legacy in (APP_DATA_DIR / "ignite_meeting_ai.db", LEGACY_BACKEND_ROOT / "ignite_meeting_ai.db"):
                if legacy.exists():
                    try:
                        shutil.copy2(legacy, target_db)
                        break
                    except OSError:
                        pass
        return f"sqlite:///{target_db.as_posix()}"
    except OSError:
        data_dir = get_app_data_dir()
        return f"sqlite:///{(data_dir / 'ignite_meeting_ai.db').as_posix()}"


def get_upload_dir(configured_upload_dir: str = "uploads") -> Path:
    raw = (configured_upload_dir or "uploads").strip()
    candidate = Path(raw)
    if candidate.is_absolute():
        upload_dir = candidate
    elif raw == "uploads":
        upload_dir = get_app_data_dir() / "uploads"
    else:
        upload_dir = LEGACY_BACKEND_ROOT / raw
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


def resolve_stored_file(
    filename: str,
    configured_upload_dir: str = "uploads",
    subdir: str = "",
) -> Path | None:
    safe_name = Path(filename).name
    primary_root = get_upload_dir(configured_upload_dir)
    primary = (primary_root / subdir / safe_name) if subdir else (primary_root / safe_name)
    if primary.exists():
        return primary

    legacy_root = LEGACY_BACKEND_ROOT / "uploads"
    legacy = (legacy_root / subdir / safe_name) if subdir else (legacy_root / safe_name)
    if legacy.exists():
        return legacy
    return None


# ==========================================================================
# SUPABASE STORAGE HELPERS (Global persistent audio/avatar storage on Vercel)
# ==========================================================================
def is_supabase_storage_configured() -> bool:
    from app.core.config import settings

    return bool(
        (settings.SUPABASE_URL or "").strip()
        and (settings.SUPABASE_SERVICE_ROLE_KEY or "").strip()
    )


def get_supabase_public_url(object_path: str) -> str:
    from app.core.config import settings

    base = (settings.SUPABASE_URL or "").strip().rstrip("/")
    bucket = (settings.SUPABASE_STORAGE_BUCKET or "clario-media").strip()
    clean_obj = object_path.lstrip("/")
    return f"{base}/storage/v1/object/public/{bucket}/{clean_obj}"


async def upload_to_supabase_storage(
    object_path: str,
    content: bytes,
    content_type: str | None = None,
) -> str | None:
    """Upload bytes to Supabase Storage bucket; returns public URL on success or None if not configured."""
    if not is_supabase_storage_configured():
        return None
    from app.core.config import settings

    base = settings.SUPABASE_URL.strip().rstrip("/")
    key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    bucket = (settings.SUPABASE_STORAGE_BUCKET or "clario-media").strip()
    clean_obj = object_path.lstrip("/")
    mime = content_type or mimetypes.guess_type(clean_obj)[0] or "application/octet-stream"

    url = f"{base}/storage/v1/object/{bucket}/{clean_obj}"
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {key}",
                    "apikey": key,
                    "Content-Type": mime,
                    "x-upsert": "true",
                },
                content=content,
            )
            if resp.is_success:
                return get_supabase_public_url(clean_obj)
    except Exception:
        return None
    return None


async def download_from_supabase_storage(
    object_path: str,
    dest_path: Path,
) -> Path | None:
    """Download an object from Supabase Storage into dest_path (needed on stateless Vercel cold starts)."""
    if not is_supabase_storage_configured():
        return None
    from app.core.config import settings

    base = settings.SUPABASE_URL.strip().rstrip("/")
    key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    bucket = (settings.SUPABASE_STORAGE_BUCKET or "clario-media").strip()
    clean_obj = object_path.lstrip("/")
    # Use authenticated endpoint so both private and public buckets work seamlessly
    url = f"{base}/storage/v1/object/authenticated/{bucket}/{clean_obj}"
    public_url = get_supabase_public_url(clean_obj)
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.get(
                url,
                headers={"Authorization": f"Bearer {key}", "apikey": key},
            )
            if not resp.is_success:
                resp = await client.get(public_url)
            if resp.is_success and resp.content:
                dest_path.parent.mkdir(parents=True, exist_ok=True)
                dest_path.write_bytes(resp.content)
                return dest_path
    except Exception:
        return None
    return None


async def delete_from_supabase_storage(object_path: str) -> None:
    if not is_supabase_storage_configured():
        return
    from app.core.config import settings

    base = settings.SUPABASE_URL.strip().rstrip("/")
    key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    bucket = (settings.SUPABASE_STORAGE_BUCKET or "clario-media").strip()
    clean_obj = object_path.lstrip("/")
    url = f"{base}/storage/v1/object/{bucket}/{clean_obj}"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            await client.delete(
                url,
                headers={"Authorization": f"Bearer {key}", "apikey": key},
            )
    except Exception:
        pass
