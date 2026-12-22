from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"t-{uuid4().hex[:12]}"
    )
    meeting_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("meetings.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    assignee: Mapped[str] = mapped_column(
        String(120), default="Unassigned", nullable=False
    )
    priority: Mapped[str] = mapped_column(
        String(32), default="Medium", nullable=False
    )  # Urgent | Important | Medium | Low
    due_date: Mapped[str] = mapped_column(
        String(64), default="Upcoming", nullable=False
    )
    completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )

    meeting: Mapped["Meeting"] = relationship("Meeting", back_populates="tasks")
