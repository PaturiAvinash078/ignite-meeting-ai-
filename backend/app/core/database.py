from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings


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
    return {"pool_pre_ping": True}


engine = create_engine(
    settings.DATABASE_URL,
    **_build_engine_kwargs(settings.DATABASE_URL),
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


def init_db() -> None:
    # Ensure SQLAlchemy models are imported before creating tables.
    from sqlalchemy import inspect, text

    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    # Non-destructive lightweight SQLite migration for newly added JSON columns
    try:
        inspector = inspect(engine)
        if "meetings" in inspector.get_table_names():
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
    except Exception:
        pass
