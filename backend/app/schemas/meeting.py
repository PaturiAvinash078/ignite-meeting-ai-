from typing import Any

from pydantic import BaseModel, Field


class TaskItem(BaseModel):
    id: str | None = None
    meetingId: str | None = None
    title: str = Field(min_length=1, max_length=500)
    assignee: str = "Unassigned"
    priority: str = "Medium"
    dueDate: str = "Upcoming"
    completed: bool = False


class MeetingCreateRequest(BaseModel):
    id: str | None = None
    title: str = Field(min_length=1, max_length=255)
    dateLabel: str | None = None
    scheduledIso: str = ""
    reminderMinutes: int = Field(default=10, ge=0, le=1440)
    sourceType: str = "Uploaded"
    format: str = "MP4"
    duration: str = "15:00"
    durationSeconds: int = Field(default=900, ge=0)
    platform: str = "Clario Workspace"
    participants: list[str] = Field(default_factory=lambda: ["Team"])
    agenda: str = ""
    status: str = "Pending"
    summary: str = ""
    summaryText: str = ""
    discussionPoints: list[dict[str, Any]] = Field(default_factory=list)
    decisions: list[dict[str, Any]] = Field(default_factory=list)
    tasks: list[TaskItem] = Field(default_factory=list)
    transcript: list[dict[str, Any]] = Field(default_factory=list)
    notified: bool = False


class MeetingUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    dateLabel: str | None = None
    scheduledIso: str | None = None
    reminderMinutes: int | None = Field(default=None, ge=0, le=1440)
    sourceType: str | None = None
    format: str | None = None
    duration: str | None = None
    durationSeconds: int | None = Field(default=None, ge=0)
    platform: str | None = None
    participants: list[str] | None = None
    agenda: str | None = None
    status: str | None = None
    summary: str | None = None
    summaryText: str | None = None
    discussionPoints: list[dict[str, Any]] | None = None
    decisions: list[dict[str, Any]] | None = None
    transcript: list[dict[str, Any]] | None = None
    notified: bool | None = None


class MeetingResponse(BaseModel):
    id: str
    title: str
    dateLabel: str
    createdAt: str
    scheduledIso: str = ""
    reminderMinutes: int = 10
    sourceType: str
    format: str
    duration: str
    durationSeconds: int
    platform: str
    participants: list[str]
    agenda: str = ""
    status: str
    summary: str = ""
    summary_text: str = ""
    summaryText: str = ""
    discussionPoints: list[dict[str, Any]] = Field(default_factory=list)
    decisions: list[dict[str, Any]] = Field(default_factory=list)
    tasks: list[TaskItem] = Field(default_factory=list)
    transcript: list[dict[str, Any]] = Field(default_factory=list)
    audioUrl: str | None = None
    originalFilename: str | None = None
    notified: bool = False
    processorMode: str = "heuristic-oss"
