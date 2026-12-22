from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"sup-{uuid4().hex[:10]}"
    )
    category: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


class ArticleFeedback(Base):
    __tablename__ = "article_feedback"

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True, default=lambda: f"fb-{uuid4().hex[:10]}"
    )
    article_id: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    vote: Mapped[str] = mapped_column(String(16), nullable=False)  # yes | no
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
