from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.support import ArticleFeedback, SupportTicket
from app.schemas.support import (
    ArticleFeedbackRequest,
    ArticleFeedbackResponse,
    SupportTicketRequest,
    SupportTicketResponse,
)

router = APIRouter(prefix="/support", tags=["support"])


@router.post(
    "/tickets",
    response_model=SupportTicketResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_support_ticket(
    payload: SupportTicketRequest,
    db: Session = Depends(get_db),
) -> SupportTicketResponse:
    ticket = SupportTicket(
        category=payload.category.strip(),
        email=str(payload.email).strip().lower(),
        message=payload.message.strip(),
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return SupportTicketResponse(
        id=ticket.id,
        category=ticket.category,
        email=ticket.email,
        status=ticket.status,
        message=(
            f"Received your {ticket.category} (Ticket #{ticket.id}) — "
            f"our support team will reply to {ticket.email} shortly."
        ),
    )


@router.post(
    "/feedback",
    response_model=ArticleFeedbackResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_article_feedback(
    payload: ArticleFeedbackRequest,
    db: Session = Depends(get_db),
) -> ArticleFeedbackResponse:
    fb = ArticleFeedback(article_id=payload.article_id.strip(), vote=payload.vote)
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return ArticleFeedbackResponse(
        id=fb.id,
        article_id=fb.article_id,
        vote=fb.vote,
        message=(
            "Thanks for your feedback!"
            if fb.vote == "yes"
            else "Thanks — we'll use your feedback to improve this guide."
        ),
    )
