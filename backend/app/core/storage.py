import os
import shutil
import tempfile
from pathlib import Path

LEGACY_BACKEND_ROOT = Path(__file__).resolve().parents[2]
APP_DATA_DIR = Path(os.environ.get("CLARIO_DATA_DIR") or (Path.home() / ".clario_ai"))


def get_app_data_dir() -> Path:
    """Persistent runtime data directory outside the VS Code workspace (and cloud-safe in Docker/Render/HF Spaces)."""
    for candidate in (APP_DATA_DIR, Path(tempfile.gettempdir()) / "clario_ai"):
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            return candidate
        except OSError:
            continue
    return LEGACY_BACKEND_ROOT


def get_default_database_url() -> str:
    data_dir = get_app_data_dir()
    target_db = data_dir / "ignite_meeting_ai.db"
    legacy_db = LEGACY_BACKEND_ROOT / "ignite_meeting_ai.db"
    if not target_db.exists() and legacy_db.exists():
        try:
            shutil.copy2(legacy_db, target_db)
        except OSError:
            pass
    return f"sqlite:///{target_db.as_posix()}"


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
