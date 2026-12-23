import os
import sys
from pathlib import Path

# Point runtime temp storage to /tmp on Vercel's read-only serverless filesystem
os.environ.setdefault("CLARIO_DATA_DIR", "/tmp/clario_ai")

# Add backend/ to Python path so `app.*` imports cleanly on Vercel
ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import init_db  # noqa: E402
from app.main import app  # noqa: E402

# Ensure all Supabase PostgreSQL tables exist cleanly on serverless cold start
try:
    init_db()
except Exception:
    # Lifespan will also attempt initialization and log detailed diagnostics if DB env vars are missing
    pass
