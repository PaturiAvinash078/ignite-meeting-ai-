from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class Meeting(Base):
    __tablename__ = "meetings"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"mtg-{uuid4().hex[:12]}"
    )
    user_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    date_label: Mapped[str] = mapped_column(String(120), nullable=False)
    scheduled_iso: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    reminder_minutes: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    source_type: Mapped[str] = mapped_column(
        String(32), default="Uploaded", nullable=False
    )  # Uploaded | Recorded | Scheduled
    format: Mapped[str] = mapped_column(String(16), default="MP4", nullable=False)
    duration: Mapped[str] = mapped_column(String(64), default="15:00", nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=900, nullable=False)
    platform: Mapped[str] = mapped_column(
        String(120), default="Clario Workspace", nullable=False
    )
    agenda: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="Pending", index=True, nullable=False
    )  # Completed | Pending | Upcoming

    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary_text: Mapped[str] = mapped_column(Text, default="", nullable=False)

    participants_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    discussion_points_json: Mapped[str] = mapped_column(
        Text, default="[]", nullable=False
    )
    decisions_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    transcript_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)

    # Local uploaded/recorded file reference (stored under backend/uploads/)
    audio_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    audio_content_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)

    notified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    tasks: Mapped[list["Task"]] = relationship(
        "Task", back_populates="meeting", cascade="all, delete-orphan"
    )
