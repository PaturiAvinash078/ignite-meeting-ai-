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
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
