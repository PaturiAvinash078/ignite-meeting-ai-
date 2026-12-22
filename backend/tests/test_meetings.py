from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db
from app.main import create_app
from app.services.meeting_service import seed_default_meetings_if_empty


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()
    seed_default_meetings_if_empty(session)
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[TestClient, None, None]:
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_seeded_meetings_and_filtering(client: TestClient) -> None:
    resp = client.get("/api/v1/meetings")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 4

    completed = client.get("/api/v1/meetings?status=completed").json()
    assert len(completed) == 2
    assert all(m["status"] == "Completed" for m in completed)

    search = client.get("/api/v1/meetings?q=Hackathon").json()
    assert any("Hackathon" in m["title"] for m in search)


def test_meeting_crud_and_exports(client: TestClient) -> None:
    create = client.post(
        "/api/v1/meetings",
        json={
            "title": "Sprint Review Demo",
            "sourceType": "Scheduled",
            "format": "LIVE",
            "platform": "Google Meet",
            "status": "Upcoming",
            "scheduledIso": "2026-12-25T10:00",
            "participants": ["Harshith", "Team"],
            "agenda": "Demo connected backend",
        },
    )
    assert create.status_code == 201
    mtg_id = create.json()["id"]

    # Summarize existing pending/upcoming meeting
    summarized = client.post(f"/api/v1/meetings/{mtg_id}/summarize")
    assert summarized.status_code == 200
    assert summarized.json()["status"] == "Completed"
    assert summarized.json()["summaryText"]

    # Update summary text
    patched = client.patch(
        f"/api/v1/meetings/{mtg_id}",
        json={"summary": "Updated summary after review."},
    )
    assert patched.status_code == 200
    assert patched.json()["summary"] == "Updated summary after review."

    # Exports (txt, md, json, csv, ics)
    for fmt in ("txt", "md", "json", "csv", "ics"):
        exp = client.get(f"/api/v1/meetings/{mtg_id}/export?fmt={fmt}")
        assert exp.status_code == 200
        assert len(exp.content) > 10

    # Delete
    deleted = client.delete(f"/api/v1/meetings/{mtg_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/meetings/{mtg_id}").status_code == 404


def test_upload_transcript_and_audio_playback(client: TestClient) -> None:
    vtt_content = (
        "WEBVTT\n\n"
        "00:00:05.000 --> 00:00:12.000\n"
        "Alice: We decided to launch the beta on Monday.\n\n"
        "00:00:15.000 --> 00:00:25.000\n"
        "Bob: Urgent: I will deploy the FastAPI backend by Friday.\n"
    ).encode("utf-8")

    resp = client.post(
        "/api/v1/meetings/summarize",
        files={"file": ("standup.vtt", vtt_content, "text/vtt")},
        data={"title": "Weekly Standup", "source_type": "Uploaded", "save": "true"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "Weekly Standup"
    assert data["status"] == "Completed"
    assert data["processorMode"] == "transcript-parser-oss"
    assert len(data["transcript"]) == 2
    assert any("decided" in d["text"].lower() for d in data["decisions"])
    assert any(t["priority"] == "Urgent" for t in data["tasks"])
    assert data["audioUrl"]

    # Stream back the saved file
    stream = client.get(data["audioUrl"])
    assert stream.status_code == 200
    assert b"launch the beta" in stream.content

    # Legacy alias /api/meetings/summarize also works
    alias_resp = client.post(
        "/api/meetings/summarize",
        files={"file": ("notes.txt", b"Carol: Agreed on dark theme. Action item: Update docs tomorrow.", "text/plain")},
        data={"title": "Alias Notes"},
    )
    assert alias_resp.status_code == 200
    assert alias_resp.json()["title"] == "Alias Notes"


def test_overview_analytics_support_and_status(client: TestClient) -> None:
    ov = client.get("/api/v1/analytics/overview")
    assert ov.status_code == 200
    assert ov.json()["total_meetings"] == 4
    assert ov.json()["completed_count"] == 2
    assert ov.json()["total_tasks"] >= 5

    status_resp = client.get("/api/v1/health/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["overall"] == "Operational"

    ticket = client.post(
        "/api/v1/support/tickets",
        json={
            "category": "Bug Report",
            "email": "user@example.com",
            "message": "Audio upload check works great!",
        },
    )
    assert ticket.status_code == 201
    assert ticket.json()["id"].startswith("sup-")

    feedback = client.post(
        "/api/v1/support/feedback",
        json={"article_id": "what-is-clario", "vote": "yes"},
    )
    assert feedback.status_code == 201
    assert feedback.json()["vote"] == "yes"
