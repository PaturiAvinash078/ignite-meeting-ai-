from collections.abc import Generator
import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_VALID_PG_QUERY_KEYS = {
    "sslmode",
    "connect_timeout",
    "application_name",
    "options",
    "target_session_attrs",
}


def _normalize_database_url(raw_url: str) -> str:
    """Normalize Supabase / Vercel POSTGRES_URL connection strings for SQLAlchemy 2 + psycopg3."""
    url = (raw_url or "").strip().strip('"').strip("'")
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://") and "+psycopg" not in url and "+asyncpg" not in url:
        url = "postgresql+psycopg://" + url[len("postgresql://") :]

    if url.startswith("postgresql"):
        parts = urlsplit(url)
        # Strip non-libpq query params injected by Vercel/Supabase (e.g. supa=base-pooler.x, pgbouncer=true)
        cleaned_qs = [
            (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False) if k in _VALID_PG_QUERY_KEYS
        ]
        cloud_pg_hosts = ("supabase.co", "supabase.com", "neon.tech", "render.com", "railway.app", "vercel-storage")
        if any(h in parts.netloc for h in cloud_pg_hosts) and not any(
            k == "sslmode" for k, _ in cleaned_qs
        ):
            cleaned_qs.append(("sslmode", "require"))
        url = urlunsplit(
            (parts.scheme, parts.netloc, parts.path, urlencode(cleaned_qs), parts.fragment)
        )
    return url


def _ensure_sqlite_parent_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///") and not database_url.endswith(":memory:"):
        raw_path = database_url[len("sqlite:///") :]
        if raw_path:
            try:
                Path(raw_path).parent.mkdir(parents=True, exist_ok=True)
            except OSError:
                pass


def _build_engine_kwargs(database_url: str) -> dict:
    if database_url.startswith("sqlite"):
        _ensure_sqlite_parent_dir(database_url)
        return {"connect_args": {"check_same_thread": False}}

    is_serverless = bool(os.environ.get("VERCEL"))
    is_pgbouncer = "pooler.supabase.com" in database_url or ":6543" in database_url

    kwargs: dict = {"pool_pre_ping": True}
    if is_serverless or is_pgbouncer:
        # NullPool + prepare_threshold=None ensures clean serverless & Supabase PgBouncer transaction pooling
        kwargs["poolclass"] = NullPool
        kwargs["connect_args"] = {"prepare_threshold": None}
    else:
        kwargs["pool_recycle"] = 300
    return kwargs


RESOLVED_DATABASE_URL = _normalize_database_url(settings.DATABASE_URL)

engine = create_engine(
    RESOLVED_DATABASE_URL,
    **_build_engine_kwargs(RESOLVED_DATABASE_URL),
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


_DB_INITIALIZED = False


def init_db() -> None:
    global _DB_INITIALIZED
    # Ensure SQLAlchemy models are imported before creating tables.
    from sqlalchemy import inspect, text

    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    # Non-destructive lightweight migration for newly added columns (works on both SQLite & Supabase Postgres)
    try:
        inspector = inspect(engine)
        table_names = set(inspector.get_table_names())
        if "meetings" in table_names:
            existing_cols = {c["name"] for c in inspector.get_columns("meetings")}
            with engine.begin() as conn:
                if "summary_points_json" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN summary_points_json TEXT NOT NULL DEFAULT '[]'")
                    )
                if "ai_decisions_json" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN ai_decisions_json TEXT NOT NULL DEFAULT '[]'")
                    )
                if "suggested_tasks_json" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN suggested_tasks_json TEXT NOT NULL DEFAULT '[]'")
                    )
                if "language" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN language VARCHAR(32) NOT NULL DEFAULT 'en'")
                    )
                if "language_label" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN language_label VARCHAR(80) NOT NULL DEFAULT 'English'")
                    )
                if "english_translation_json" not in existing_cols:
                    conn.execute(
                        text("ALTER TABLE meetings ADD COLUMN english_translation_json TEXT NOT NULL DEFAULT ''")
                    )

        # Ensure users.avatar_url is TEXT on PostgreSQL so data URLs / long storage URLs never truncate
        if "users" in table_names and engine.dialect.name == "postgresql":
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ALTER COLUMN avatar_url TYPE TEXT"))
    except Exception as exc:
        logger.warning("Lightweight schema migration check skipped/failed: %s", exc)
    _DB_INITIALIZED = True


def check_database_health() -> dict[str, object]:
    """Verify live database connectivity and report driver & persistence status safely."""
    from sqlalchemy import text

    driver = "postgresql" if RESOLVED_DATABASE_URL.startswith("postgresql") else "sqlite"
    is_ephemeral = driver == "sqlite" and bool(os.environ.get("VERCEL"))
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {
            "connected": True,
            "driver": driver,
            "persistent": not is_ephemeral,
        }
    except Exception as exc:
        logger.error("Database health check failed (%s): %s", driver, exc)
        return {
            "connected": False,
            "driver": driver,
            "persistent": not is_ephemeral,
        }
