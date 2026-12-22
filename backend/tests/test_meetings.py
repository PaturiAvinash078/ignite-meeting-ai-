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
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_full_end_to_end_workspace_flow(client: TestClient) -> None:
    # 1. Signup & authenticate
    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Avinash",
            "email": "avinash@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert signup.status_code == 201
    token = signup.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Brand-new user starts completely empty (0 meetings, 0 tasks, 0 analytics)
    mtgs_resp = client.get("/api/v1/meetings", headers=headers)
    assert mtgs_resp.status_code == 200
    assert mtgs_resp.json() == []
    assert client.get("/api/v1/tasks", headers=headers).json() == []
    empty_an = client.get("/api/v1/analytics?range=week", headers=headers).json()
    assert empty_an["totalMeetings"] == 0
    assert empty_an["tasksExtracted"] == 0

    # 2b. Second new user is strictly isolated from User 1's data
    signup2 = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Teammate",
            "email": "teammate@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert signup2.status_code == 201
    headers2 = {"Authorization": f"Bearer {signup2.json()['access_token']}"}

    # 3. Create a scheduled meeting
    sched = client.post(
        "/api/v1/meetings",
        headers=headers,
        json={
            "title": "Demo Review Sync",
            "sourceType": "Scheduled",
            "format": "LIVE",
            "platform": "Google Meet",
            "scheduledIso": "2026-12-24T10:00",
            "status": "Upcoming",
            "participants": ["Avinash", "Priya"],
            "agenda": "Review final demo",
        },
    )
    assert sched.status_code == 201
    sched_id = sched.json()["id"]

    # 4. Create, update, and verify task reflects in real-time analytics
    task_resp = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={
            "meetingId": sched_id,
            "title": "Test live recording bar",
            "assignee": "Avinash",
            "priority": "Urgent",
            "status": "Pending",
            "dueIso": "2026-12-23",
        },
    )
    assert task_resp.status_code == 201
    task_id = task_resp.json()["id"]

    patch_task = client.patch(
        f"/api/v1/tasks/{task_id}",
        headers=headers,
        json={"status": "Completed", "completed": True},
    )
    assert patch_task.status_code == 200
    assert patch_task.json()["status"] == "Completed"

    # 5. Real-time analytics (User 1 sees 1 meeting & 1 task; User 2 still sees 0!)
    analytics = client.get("/api/v1/analytics?range=week", headers=headers)
    assert analytics.status_code == 200
    an_data = analytics.json()
    assert an_data["totalMeetings"] == 1
    assert an_data["tasksExtracted"] == 1
    assert an_data["tasksCompleted"] == 1
    assert len(an_data["activity"]) == 7

    assert client.get("/api/v1/meetings", headers=headers2).json() == []
    assert client.get("/api/v1/tasks", headers=headers2).json() == []
    assert client.get("/api/v1/analytics?range=week", headers=headers2).json()["totalMeetings"] == 0

    # 6. Settings GET & PUT
    put_set = client.put(
        "/api/v1/settings",
        headers=headers,
        json={
            "profile": {"fullName": "Avinash Kumar"},
            "notifications": {"meetingSummary": True, "taskDeadline": True},
            "preferences": {"theme": "light", "language": "English", "timezone": "Asia/Kolkata"},
            "ai": {"summaryLength": "short", "autoTaskExtraction": True, "speakerIdentification": True},
        },
    )
    assert put_set.status_code == 200
    assert put_set.json()["preferences"]["theme"] == "light"
    assert put_set.json()["profile"]["fullName"] == "Avinash Kumar"

    # 7. Support ticket
    sup = client.post(
        "/api/v1/support",
        json={
            "category": "Technical Issue",
            "email": "avinash@example.com",
            "message": "Testing live support submission",
        },
    )
    assert sup.status_code == 201

    # 8. Change password
    chg = client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={
            "current_password": "StrongPassword123!",
            "new_password": "NewStrongPassword456!",
        },
    )
    assert chg.status_code == 200

    # 9. Delete task & meeting
    assert client.delete(f"/api/v1/tasks/{task_id}", headers=headers).status_code == 200
    assert client.delete(f"/api/v1/meetings/{sched_id}", headers=headers).status_code == 200

    # 10. Delete account
    del_acc = client.delete("/api/v1/auth/account", headers=headers)
    assert del_acc.status_code == 200
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_upload_summarize_past_schedule_and_avatar(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))

    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Avinash07",
            "email": "avinash07@example.com",
            "password": "StrongPassword1!",
        },
    )
    assert signup.status_code == 201
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}

    # 1. Past schedule timestamp must be rejected (400)
    past_sched = client.post(
        "/api/v1/meetings",
        headers=headers,
        json={
            "title": "Old Meeting",
            "sourceType": "Scheduled",
            "format": "LIVE",
            "scheduledIso": "2020-01-01T10:00",
            "status": "Upcoming",
        },
    )
    assert past_sched.status_code == 400

    # 2. Multipart transcript upload -> preview-summarize -> confirm save
    sample_vtt = b"WEBVTT\n\n00:00:05.000 --> 00:00:12.000\nAvinash: We decided to ship Clario today.\n00:00:15.000 --> 00:00:22.000\nPriya: I will deploy the backend by tomorrow.\n"
    prev = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("standup.vtt", sample_vtt, "text/vtt")},
        data={"title": "Morning Standup", "source_type": "Uploaded"},
    )
    assert prev.status_code == 200
    preview_data = prev.json()
    assert preview_data["title"] == "Morning Standup"
    assert preview_data["audioFilename"]
    assert len(preview_data["tasks"]) >= 1
    assert "CLARIO AI" in preview_data["summaryText"]

    saved = client.post("/api/v1/meetings", headers=headers, json=preview_data)
    assert saved.status_code == 201
    saved_id = saved.json()["id"]
    assert client.get(f"/api/v1/meetings/{saved_id}/audio").status_code == 200

    # 2b. Binary MP3 Import Audio upload -> preview-summarize -> confirm save -> audio streaming
    fake_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x21" + b"\xff\xfb\x90\x00" * 64
    mp3_prev = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("WhatsApp_Audio.mp3", fake_mp3, "audio/mpeg")},
        data={
            "title": "WhatsApp Audio Sync",
            "source_type": "Uploaded",
            "duration": "03:20",
            "duration_seconds": "200",
        },
    )
    assert mp3_prev.status_code == 200
    mp3_data = mp3_prev.json()
    assert mp3_data["format"] == "MP3"
    assert mp3_data["duration"] == "03:20"
    assert mp3_data["audioFilename"].endswith("_WhatsApp_Audio.mp3")
    mp3_saved = client.post("/api/v1/meetings", headers=headers, json=mp3_data)
    assert mp3_saved.status_code == 201
    assert client.get(f"/api/v1/meetings/{mp3_saved.json()['id']}/audio").status_code == 200

    # 2c. Live Recording (.webm + real-time live_transcript) -> real decisions, tasks & summary
    fake_webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 256
    live_prev = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("live-recording-123.webm", fake_webm, "audio/webm")},
        data={
            "title": "Live Hackathon Sync",
            "source_type": "Recorded",
            "platform": "Microphone",
            "duration": "01:45",
            "duration_seconds": "105",
            "live_transcript": (
                "[00:05] Avinash: We decided to finalize the Clario AI live demo today.\n"
                "[00:22] Priya: I will deploy the FastAPI server urgently today.\n"
                "[00:40] Rahul: Please prepare the final pitch deck by tomorrow."
            ),
        },
    )
    assert live_prev.status_code == 200
    live_data = live_prev.json()
    assert live_data["transcriptionEngine"] == "live-speech"
    assert len(live_data["decisions"]) >= 1
    assert len(live_data["tasks"]) >= 2
    assert any(t["priority"] == "Urgent" for t in live_data["tasks"])
    live_saved = client.post("/api/v1/meetings", headers=headers, json=live_data)
    assert live_saved.status_code == 201
    assert len(live_saved.json()["tasks"]) >= 2

    # 3. Profile avatar upload + fetch + delete
    fake_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
    av = client.post(
        "/api/v1/settings/avatar",
        headers=headers,
        files={"file": ("profile.png", fake_png, "image/png")},
    )
    assert av.status_code == 200
    avatar_url = av.json()["avatarUrl"]
    assert client.get(avatar_url).status_code == 200
    assert client.get("/api/v1/settings", headers=headers).json()["profile"]["avatarDataUrl"] == avatar_url
    assert client.delete("/api/v1/settings/avatar", headers=headers).status_code == 200
    # Ensure avatar stays removed even after subsequent PUT /settings
    assert client.put("/api/v1/settings", headers=headers, json={"preferences": {"theme": "dark"}}).status_code == 200
    assert client.get("/api/v1/settings", headers=headers).json()["profile"]["avatarDataUrl"] == ""

    # 4. Frontend served directly from FastAPI root (no Live Server needed!)
    home_page = client.get("/")
    assert home_page.status_code == 200
    assert "Clario" in home_page.text
    assert "no-store" in home_page.headers.get("cache-control", "")

    # 5. Signup with auto_login=false does not set cookie, then login + single-click delete account removes everything
    reg = client.post(
        "/api/v1/auth/signup?auto_login=false",
        json={
            "full_name": "FreshUser",
            "email": "freshuser@example.com",
            "password": "FreshUser1!",
        },
    )
    assert reg.status_code == 201

    login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "freshuser@example.com", "password": "FreshUser1!"},
    )
    assert login.status_code == 200
    fresh_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Create a meeting and delete account in one call
    mtg = client.post(
        "/api/v1/meetings",
        headers=fresh_headers,
        json={"title": "Temp Meeting", "status": "Completed", "summary": "Test"},
    )
    assert mtg.status_code == 201

    del_resp = client.delete("/api/v1/auth/account", headers=fresh_headers)
    assert del_resp.status_code == 200
    assert client.post(
        "/api/v1/auth/login",
        json={"identifier": "freshuser@example.com", "password": "FreshUser1!"},
    ).status_code == 401
