from pydantic import BaseModel, EmailStr, Field


class SupportTicketRequest(BaseModel):
    category: str = Field(min_length=1, max_length=120)
    email: EmailStr
    message: str = Field(min_length=6, max_length=4000)


class SupportTicketResponse(BaseModel):
    id: str
    category: str
    email: str
    status: str
    message: str


class ArticleFeedbackRequest(BaseModel):
    article_id: str = Field(min_length=1, max_length=120)
    vote: str = Field(pattern="^(yes|no)$")


class ArticleFeedbackResponse(BaseModel):
    id: str
    article_id: str
    vote: str
    message: str
