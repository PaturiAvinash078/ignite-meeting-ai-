from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class Meeting(Base):
    __tablename__ = "meetings"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid4())
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    date_label: Mapped[str] = mapped_column(String(100), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="Uploaded", nullable=False)
    format: Mapped[str] = mapped_column(String(24), default="MP4", nullable=False)
    duration: Mapped[str] = mapped_column(String(48), default="15:00", nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=900, nullable=False)
    platform: Mapped[str] = mapped_column(
        String(80), default="Clario Workspace", nullable=False
    )

    participants_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    agenda: Mapped[str] = mapped_column(Text, default="", nullable=False)
    scheduled_iso: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    reminder_minutes: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    notified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    status: Mapped[str] = mapped_column(String(32), default="Completed", nullable=False)
    audio_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    language: Mapped[str] = mapped_column(String(32), default="en", nullable=False)
    language_label: Mapped[str] = mapped_column(String(80), default="English", nullable=False)

    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary_points_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    discussion_points_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    decisions_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    ai_decisions_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    suggested_tasks_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    transcript_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    english_translation_json: Mapped[str] = mapped_column(Text, default="", nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    tasks: Mapped[list["Task"]] = relationship(
        "Task", back_populates="meeting", cascade="all, delete-orphan"
    )


class UserSettings(Base):
    __tablename__ = "user_settings"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(64), unique=True, index=True, nullable=False
    )
    notifications_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    preferences_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    ai_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid4())
    )
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
