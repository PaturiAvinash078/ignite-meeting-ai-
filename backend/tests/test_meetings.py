from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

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

    # 2. List meetings (auto-seeds starter workspace)
    mtgs_resp = client.get("/api/v1/meetings", headers=headers)
    assert mtgs_resp.status_code == 200
    mtgs = mtgs_resp.json()
    assert len(mtgs) >= 3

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

    # 5. Real-time analytics
    analytics = client.get("/api/v1/analytics?range=week", headers=headers)
    assert analytics.status_code == 200
    an_data = analytics.json()
    assert an_data["totalMeetings"] >= 1
    assert an_data["tasksExtracted"] >= 1
    assert len(an_data["activity"]) == 7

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
