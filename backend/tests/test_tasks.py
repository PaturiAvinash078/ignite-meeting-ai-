from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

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
def client(db_session: Session) -> Generator[TestClient, None, None]:
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_tasks_crud(client: TestClient) -> None:
    initial = client.get("/api/v1/tasks")
    assert initial.status_code == 200
    assert len(initial.json()) >= 5

    # Create task under seeded meeting mtg-101
    created = client.post(
        "/api/v1/meetings/mtg-101/tasks",
        json={
            "title": "Verify frontend-backend sync",
            "assignee": "Harshith",
            "priority": "Urgent",
            "dueDate": "Tomorrow",
        },
    )
    assert created.status_code == 201
    task_id = created.json()["id"]
    assert created.json()["meetingId"] == "mtg-101"

    # Toggle completed
    updated = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"completed": True, "priority": "Important"},
    )
    assert updated.status_code == 200
    assert updated.json()["completed"] is True
    assert updated.json()["priority"] == "Important"

    # Filter completed tasks
    done = client.get("/api/v1/tasks?completed=true").json()
    assert any(t["id"] == task_id for t in done)

    # Delete task
    assert client.delete(f"/api/v1/tasks/{task_id}").status_code == 204
    assert client.patch(f"/api/v1/tasks/{task_id}", json={"completed": False}).status_code == 404
