from typing import Any

from pydantic import BaseModel, Field


class TaskPayload(BaseModel):
    id: str | None = None
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    assignee: str = "Unassigned"
    priority: str = "Medium"
    status: str = "Pending"
    completed: bool | None = None
    dueIso: str = ""
    dueDate: str = ""
    sourceQuote: str = ""
    sourceTime: str = ""


class MeetingCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    dateLabel: str = ""
    sourceType: str = "Uploaded"
    format: str = "MP4"
    duration: str = "15:00"
    durationSeconds: int = 900
    platform: str = "Clario Workspace"
    participants: list[str] = Field(default_factory=list)
    agenda: str = ""
    scheduledIso: str = ""
    reminderMinutes: int = 10
    status: str = "Completed"
    audioFilename: str | None = None
    language: str = "en"
    languageLabel: str = "English"
    summary: str = ""
    summaryText: str = ""
    summaryPoints: list[dict[str, Any]] = Field(default_factory=list)
    discussionPoints: list[dict[str, Any]] = Field(default_factory=list)
    decisions: list[dict[str, Any]] = Field(default_factory=list)
    aiSuggestedDecisions: list[dict[str, Any]] = Field(default_factory=list)
    suggestedTasks: list[dict[str, Any]] = Field(default_factory=list)
    tasks: list[TaskPayload] = Field(default_factory=list)
    transcript: list[dict[str, Any]] = Field(default_factory=list)


class MeetingUpdateRequest(BaseModel):
    title: str | None = None
    summary: str | None = None
    summaryText: str | None = None
    summaryPoints: list[dict[str, Any]] | None = None
    discussionPoints: list[dict[str, Any]] | None = None
    decisions: list[dict[str, Any]] | None = None
    aiSuggestedDecisions: list[dict[str, Any]] | None = None
    suggestedTasks: list[dict[str, Any]] | None = None
    status: str | None = None
    notified: bool | None = None
    agenda: str | None = None
    participants: list[str] | None = None


class TaskCreateRequest(BaseModel):
    meetingId: str
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    assignee: str = "Unassigned"
    priority: str = "Medium"
    status: str = "Pending"
    dueIso: str = ""
    dueDate: str = ""
    sourceQuote: str = ""
    sourceTime: str = ""


class TaskUpdateRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    assignee: str | None = None
    priority: str | None = None
    status: str | None = None
    completed: bool | None = None
    dueIso: str | None = None
    dueDate: str | None = None


class SettingsUpdateRequest(BaseModel):
    profile: dict[str, Any] = Field(default_factory=dict)
    notifications: dict[str, Any] = Field(default_factory=dict)
    preferences: dict[str, Any] = Field(default_factory=dict)
    ai: dict[str, Any] = Field(default_factory=dict)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class SupportTicketRequest(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=255)
    message: str = Field(min_length=3, max_length=4000)
