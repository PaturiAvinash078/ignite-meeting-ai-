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
    monkeypatch.setattr(settings, "STT_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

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
    assert len(preview_data["suggestedTasks"]) >= 1
    assert preview_data["tasks"] == []
    assert "CLARIO AI" in preview_data["summaryText"]

    saved = client.post("/api/v1/meetings", headers=headers, json=preview_data)
    assert saved.status_code == 201
    saved_id = saved.json()["id"]
    assert client.get(f"/api/v1/meetings/{saved_id}/audio").status_code == 200

    # 2b. Un-transcribable dummy MP3 without STT_API_KEY must NOT return fake transcription (422)
    fake_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x21" + b"\xff\xfb\x90\x00" * 64
    bad_mp3 = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("silent.mp3", fake_mp3, "audio/mpeg")},
        data={"title": "Empty Audio", "source_type": "Uploaded"},
    )
    assert bad_mp3.status_code == 422

    # 2c. Live Recording (.webm + real-time live_transcript) -> real decisions, suggestedTasks & summary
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
                "[00:40] Speaker 1: We need to prepare the final pitch deck by tomorrow."
            ),
        },
    )
    assert live_prev.status_code == 200
    live_data = live_prev.json()
    assert live_data["transcriptionEngine"] == "live-speech"
    assert len(live_data["summaryPoints"]) >= 1
    assert len(live_data["discussionPoints"]) >= 1
    assert len(live_data["aiSuggestedDecisions"]) >= 1
    assert live_data["decisions"] == []
    assert len(live_data["suggestedTasks"]) >= 2
    # Priya's explicit "I will..." assigns to Priya; unclear "We need to..." stays Unassigned!
    assert any(t["assignee"] == "Priya" for t in live_data["suggestedTasks"])
    assert any(t["assignee"] == "Unassigned" for t in live_data["suggestedTasks"])
    live_saved = client.post("/api/v1/meetings", headers=headers, json=live_data)
    assert live_saved.status_code == 201
    live_id = live_saved.json()["id"]
    assert len(live_saved.json()["suggestedTasks"]) >= 2

    # 2d. Edit meeting/audio name + write manual Important Decision
    renamed = client.patch(
        f"/api/v1/meetings/{live_id}",
        headers=headers,
        json={
            "title": "Renamed Hackathon Final Sync",
            "decisions": [
                {"text": "Launch beta on Friday", "owner": "Avinash", "time": "00:05", "seconds": 5}
            ],
        },
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Renamed Hackathon Final Sync"
    assert len(renamed.json()["decisions"]) == 1
    assert renamed.json()["decisions"][0]["text"] == "Launch beta on Friday"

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


def test_stt_ai_api_integration_and_error_handling(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import httpx

    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))
    monkeypatch.setattr(settings, "STT_API_KEY", "test-stt-secret-key")
    monkeypatch.setattr(settings, "STT_API_BASE_URL", "https://api.stt.ai")
    monkeypatch.setattr(settings, "STT_MODEL", "large-v3-turbo")

    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "SttTester",
            "email": "stttester@example.com",
            "password": "StrongPassword1!",
        },
    )
    assert signup.status_code == 201
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}

    # Verify /stt-status never exposes the secret API key
    st_resp = client.get("/api/v1/meetings/stt-status")
    assert st_resp.status_code == 200
    assert st_resp.json()["sttAiConfigured"] is True
    assert "test-stt-secret-key" not in st_resp.text

    captured_calls: list[dict] = []

    async def fake_post(self, url, **kwargs):
        captured_calls.append({"url": url, "headers": kwargs.get("headers"), "data": kwargs.get("data"), "json": kwargs.get("json")})
        req = httpx.Request("POST", url)
        if url.endswith("/v1/transcribe"):
            return httpx.Response(
                200,
                request=req,
                json={
                    "text": "We agreed to launch on Friday. Rahul will test the mobile layout tomorrow. We need to update the documentation.",
                    "language": "en",
                    "duration": 64.0,
                    "no_speech": False,
                    "segments": [
                        {"id": 0, "start": 4.0, "end": 18.0, "text": "We agreed to launch on Friday."},
                        {"id": 1, "start": 20.0, "end": 40.0, "text": "Rahul will test the mobile layout tomorrow."},
                        {"id": 2, "start": 42.0, "end": 62.0, "text": "We need to update the documentation."},
                    ],
                },
            )
        if url.endswith("/v1/summarize"):
            return httpx.Response(
                200,
                request=req,
                json={
                    "summary": "Team aligned on Friday launch, assigned mobile layout testing to Rahul, and noted documentation updates.",
                    "style": "brief",
                    "tokens_used": 95,
                },
            )
        return httpx.Response(404, request=req)

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    # 1. Upload MP3 -> STT.ai /v1/transcribe (large-v3-turbo) -> STT.ai /v1/summarize
    res = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("sprint-sync.mp3", b"ID3-real-mp3-payload", "audio/mpeg")},
        data={"title": "Sprint Sync", "source_type": "Uploaded"},
    )
    assert res.status_code == 200
    payload = res.json()
    assert payload["transcriptionEngine"] == "stt.ai"
    assert "Friday launch" in payload["summary"]
    assert len(payload["transcript"]) == 3
    assert len(payload["suggestedTasks"]) >= 2
    assert any(t["assignee"] == "Rahul" for t in payload["suggestedTasks"])
    assert any(t["assignee"] == "Unassigned" for t in payload["suggestedTasks"])
    assert payload["tasks"] == []

    # Verify exact STT.ai auth header and model parameter
    assert captured_calls[0]["url"] == "https://api.stt.ai/v1/transcribe"
    assert captured_calls[0]["headers"]["Authorization"] == "Bearer test-stt-secret-key"
    assert captured_calls[0]["data"]["model"] == "large-v3-turbo"
    assert captured_calls[1]["url"] == "https://api.stt.ai/v1/summarize"
    assert captured_calls[1]["headers"]["Authorization"] == "Bearer test-stt-secret-key"
    assert captured_calls[1]["json"]["style"] == "brief"

    # 2. Save meeting, confirm 1 suggested task into Tasks, reject the rest
    saved = client.post("/api/v1/meetings", headers=headers, json=payload)
    assert saved.status_code == 201
    mtg_id = saved.json()["id"]
    first_sug = saved.json()["suggestedTasks"][0]

    confirmed = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={
            "meetingId": mtg_id,
            "title": first_sug["title"],
            "assignee": first_sug["assignee"],
            "priority": first_sug["priority"],
            "status": "Pending",
            "dueIso": first_sug["dueIso"],
        },
    )
    assert confirmed.status_code == 201
    assert len(client.get("/api/v1/tasks", headers=headers).json()) == 1

    # 3. Free usage limit (429) must return clear 429 error — never fake transcription
    async def fake_rate_limit(self, url, **kwargs):
        return httpx.Response(
            429,
            request=httpx.Request("POST", url),
            json={"message": "Free tier minute limit reached."},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_rate_limit)
    rl_res = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("clip.wav", b"RIFF-wav-bytes", "audio/wav")},
        data={"title": "Quota Test"},
    )
    assert rl_res.status_code == 429
    assert "Free tier" in rl_res.json()["detail"]

    # 4. STT.ai no_speech: true must return 422 error — never fake transcription
    async def fake_no_speech(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"text": "", "segments": [], "no_speech": True, "message": "No speech detected."},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_no_speech)
    ns_res = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("quiet.m4a", b"ftypM4A-bytes", "audio/mp4")},
        data={"title": "Silent Audio"},
    )
    assert ns_res.status_code == 422
    assert "No speech detected" in ns_res.json()["detail"]


def test_multilingual_diarization_and_english_translation(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import numpy as np

    from app.services.diarizer import assign_speakers_by_voice, preprocess_noisy_audio
    from app.services import translator as translator_mod

    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))
    monkeypatch.setattr(settings, "STT_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    # 1. Verify noise preprocessing & 2-speaker acoustic diarizer assign Speaker 1 & Speaker 2
    sr = 16000
    t = np.linspace(0, 2.0, sr * 2, endpoint=False, dtype=np.float32)
    # Speaker A (deep 115Hz voice + 50Hz AC hum noise) vs Speaker B (higher 245Hz voice + harmonics)
    hum = 0.04 * np.sin(2 * np.pi * 50 * t)
    voice_a = (0.3 * np.sin(2 * np.pi * 115 * t) + 0.15 * np.sin(2 * np.pi * 230 * t) + hum).astype(np.float32)
    voice_b = (0.3 * np.sin(2 * np.pi * 245 * t) + 0.2 * np.sin(2 * np.pi * 735 * t) + 0.15 * np.sin(2 * np.pi * 1470 * t) + hum).astype(np.float32)
    combined = np.concatenate([voice_a, voice_b, voice_a])
    cleaned = preprocess_noisy_audio(combined)
    assert cleaned.shape == combined.shape

    segs = [
        {"time": "00:00", "seconds": 0, "_start": 0.0, "_end": 2.0, "speaker": "Speaker 1", "text": "Hello"},
        {"time": "00:02", "seconds": 2, "_start": 2.0, "_end": 4.0, "speaker": "Speaker 1", "text": "నమస్కారం"},
        {"time": "00:04", "seconds": 4, "_start": 4.0, "_end": 6.0, "speaker": "Speaker 1", "text": "धन्यवाद"},
    ]
    assign_speakers_by_voice(cleaned, segs, sr=sr, max_speakers=4)
    assert segs[0]["speaker"] == "Speaker 1"
    assert segs[1]["speaker"] == "Speaker 2"
    assert segs[2]["speaker"] == "Speaker 1"

    # 2. Verify Telugu + Hindi + English mixed meeting preserves native script & translates to English
    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "MultiUser",
            "email": "multi@example.com",
            "password": "StrongPassword1!",
        },
    )
    assert signup.status_code == 201
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}

    mixed_transcript = (
        "[00:04] Speaker 1: మనం ఈ ప్రాజెక్ట్ డెమో రేపు పూర్తి చేయాలని నిర్ణయించాము.\n"
        "[00:18] Speaker 2: हां, हम आज बैकएंड टेस्टिंग पूरी करेंगे और कल रिपोर्ट भेजेंगे।\n"
        "[00:35] Speaker 1: Let's finalize the Telugu and Hindi support today."
    )
    prev = client.post(
        "/api/v1/meetings/preview-summarize",
        headers=headers,
        files={"file": ("mixed-sync.webm", b"\x1a\x45\xdf\xa3" + b"\x00" * 128, "audio/webm")},
        data={
            "title": "Multilingual Team Sync",
            "source_type": "Recorded",
            "language": "auto",
            "live_transcript": mixed_transcript,
        },
    )
    assert prev.status_code == 200
    pdata = prev.json()
    assert pdata["language"] == "mixed"
    assert "Telugu" in pdata["languageLabel"] and "Hindi" in pdata["languageLabel"]
    assert "Speaker 1" in pdata["participants"] and "Speaker 2" in pdata["participants"]
    # Native Telugu/Hindi script is preserved in summary & summaryPoints
    assert any("ప్రాజెక్ట్" in sp["point"] or "बैकएंड" in sp["point"] for sp in pdata["summaryPoints"])
    assert len(pdata["suggestedTasks"]) >= 1

    saved = client.post("/api/v1/meetings", headers=headers, json=pdata)
    assert saved.status_code == 201
    mtg_id = saved.json()["id"]

    # 3. Verify POST /meetings/{id}/translate converts native meeting cleanly to English
    async def fake_translate(texts: list[str]) -> list[str]:
        return [f"EN: {t}" for t in texts]

    monkeypatch.setattr(translator_mod, "translate_texts_to_english", fake_translate)
    tr_resp = client.post(f"/api/v1/meetings/{mtg_id}/translate", headers=headers)
    assert tr_resp.status_code == 200
    en_tr = tr_resp.json()["englishTranslation"]
    assert en_tr is not None
    assert en_tr["summary"].startswith("EN: ")
    assert len(en_tr["transcript"]) == 3
    assert en_tr["transcript"][0]["speaker"] == "Speaker 1"
    assert en_tr["transcript"][1]["speaker"] == "Speaker 2"


def test_cloud_readiness_security_oauth_and_storage_fallback(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from urllib.parse import unquote

    from app.api.routes import meetings as meetings_route

    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))

    # 1. Health endpoint reports live DB, storage, and AI diagnostics; /dashboard.html redirects to /home.html
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    hdata = health.json()
    assert hdata["status"] == "ok"
    assert hdata["database"]["connected"] is True
    assert "provider" in hdata["storage"]
    assert "provider" in hdata["ai"]

    dash = client.get("/dashboard.html", follow_redirects=False)
    assert dash.status_code == 302
    assert dash.headers["location"] == "/home.html"

    # 2. Cloud STT status detects Groq/Gemini/OpenAI keys accurately
    monkeypatch.setattr(settings, "STT_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    monkeypatch.setattr(settings, "GROQ_API_KEY", "test-groq-key")
    stt_st = client.get("/api/v1/meetings/stt-status")
    assert stt_st.status_code == 200
    assert stt_st.json()["cloudSttConfigured"] is True
    assert "Groq" in stt_st.json()["provider"]
    monkeypatch.setattr(settings, "GROQ_API_KEY", "")

    # 3. Dynamic OAuth redirect URI uses public forwarded host (never localhost on Vercel)
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-gid")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "test-gsec")
    monkeypatch.setattr(
        settings,
        "GOOGLE_REDIRECT_URI",
        "http://localhost:8000/api/v1/auth/oauth/google/callback",
    )
    oauth_resp = client.get(
        "/api/v1/auth/oauth/google/login",
        headers={
            "x-forwarded-host": "ignite-meeting-ai.vercel.app",
            "x-forwarded-proto": "https",
        },
        follow_redirects=False,
    )
    assert oauth_resp.status_code == 302
    decoded_loc = unquote(oauth_resp.headers["location"])
    assert "https://ignite-meeting-ai.vercel.app/api/v1/auth/oauth/google/callback" in decoded_loc
    assert "localhost:8000" not in decoded_loc

    # 4. Strict ownership isolation: unauthenticated callers cannot access/modify/delete private user data
    s1 = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Owner One", "email": "owner1@example.com", "password": "StrongPassword1!"},
    )
    assert s1.status_code == 201
    h1 = {"Authorization": f"Bearer {s1.json()['access_token']}"}

    s2 = client.post(
        "/api/v1/auth/signup?auto_login=false",
        json={"full_name": "Owner Two", "email": "owner2@example.com", "password": "StrongPassword1!"},
    )
    assert s2.status_code == 201

    created_mtg = client.post(
        "/api/v1/meetings",
        headers=h1,
        json={"title": "Private Board Sync", "status": "Completed", "summary": "Secret"},
    )
    assert created_mtg.status_code == 201
    mtg_id = created_mtg.json()["id"]

    created_task = client.post(
        "/api/v1/tasks",
        headers=h1,
        json={"meetingId": mtg_id, "title": "Private Task", "assignee": "Owner One"},
    )
    assert created_task.status_code == 201
    task_id = created_task.json()["id"]

    # Clear cookies so subsequent requests without headers are truly unauthenticated
    client.cookies.clear()
    assert client.get(f"/api/v1/meetings/{mtg_id}").status_code == 404
    assert client.patch(f"/api/v1/meetings/{mtg_id}", json={"title": "Hacked"}).status_code == 404
    assert client.delete(f"/api/v1/meetings/{mtg_id}").status_code == 404
    assert client.post("/api/v1/tasks", json={"meetingId": mtg_id, "title": "Injected"}).status_code == 404
    assert client.patch(f"/api/v1/tasks/{task_id}", json={"status": "Completed"}).status_code == 404
    assert client.delete(f"/api/v1/tasks/{task_id}").status_code == 404

    # 5. Settings profile email update persists and rejects duplicate email (409)
    upd_ok = client.put(
        "/api/v1/settings",
        headers=h1,
        json={"profile": {"fullName": "Owner One Updated", "email": "owner1_new@example.com"}},
    )
    assert upd_ok.status_code == 200
    assert upd_ok.json()["profile"]["email"] == "owner1_new@example.com"

    upd_dup = client.put(
        "/api/v1/settings",
        headers=h1,
        json={"profile": {"fullName": "Owner One Updated", "email": "owner2@example.com"}},
    )
    assert upd_dup.status_code == 409

    # 6. Stateless serverless fallback: pending summarize downloads from Supabase Storage when /tmp is empty
    pending = client.post(
        "/api/v1/meetings/upload-pending",
        headers=h1,
        files={"file": ("cloud-sync.txt", b"Alice: We decided to ship on Monday.\nBob: I will update docs tomorrow.\n", "text/plain")},
        data={"title": "Cloud Pending Sync"},
    )
    assert pending.status_code == 201
    pending_id = pending.json()["id"]
    stored_filename = pending.json()["audioFilename"]

    # Simulate Vercel cold start by removing local file from disk
    local_copy = tmp_path / "uploads" / stored_filename
    if local_copy.exists():
        local_copy.unlink()

    monkeypatch.setattr(meetings_route, "is_supabase_storage_configured", lambda: True)

    async def fake_download(object_path: str, dest_path: Path) -> Path:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_text(
            "Alice: We decided to ship on Monday.\nBob: I will update docs tomorrow.\n",
            encoding="utf-8",
        )
        return dest_path

    monkeypatch.setattr(meetings_route, "download_from_supabase_storage", fake_download)
    summed = client.post(f"/api/v1/meetings/{pending_id}/summarize", headers=h1)
    assert summed.status_code == 200
    assert summed.json()["status"] == "Completed"
    assert len(summed.json()["transcript"]) >= 2
