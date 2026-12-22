from pydantic import BaseModel, Field


class TaskCreateRequest(BaseModel):
    meetingId: str | None = None
    title: str = Field(min_length=1, max_length=500)
    assignee: str = Field(default="Unassigned", max_length=120)
    priority: str = Field(default="Medium", max_length=32)
    dueDate: str = Field(default="Upcoming", max_length=64)
    completed: bool = False


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    assignee: str | None = Field(default=None, max_length=120)
    priority: str | None = Field(default=None, max_length=32)
    dueDate: str | None = Field(default=None, max_length=64)
    completed: bool | None = None


class TaskResponse(BaseModel):
    id: str
    meetingId: str
    meetingTitle: str = ""
    title: str
    assignee: str
    priority: str
    dueDate: str
    completed: bool
