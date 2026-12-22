from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_oauth_state_token
from app.main import create_app
from app.models.user import PhoneOTP
from app.services.auth_service import OAuthProfile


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
    with TestClient(app, follow_redirects=False) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_health_check(client: TestClient) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_email_signup_login_and_distinct_errors(client: TestClient) -> None:
    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Harshith",
            "email": "harshith@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert signup.status_code == 201
    token = signup.json()["access_token"]
    assert token
    assert signup.json()["user"]["email"] == "harshith@example.com"
    assert "email" in signup.json()["user"]["auth_providers"]

    # Wrong email
    bad_email = client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "StrongPassword123!"},
    )
    assert bad_email.status_code == 401
    assert bad_email.json()["detail"] == "Incorrect email"

    # Wrong password
    bad_pw = client.post(
        "/api/v1/auth/login",
        json={"email": "harshith@example.com", "password": "WrongPassword"},
    )
    assert bad_pw.status_code == 401
    assert bad_pw.json()["detail"] == "Incorrect password"

    # Correct login via unified identifier
    ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "HARSHITH@example.com", "password": "StrongPassword123!"},
    )
    assert ok.status_code == 200
    assert ok.json()["user"]["email"] == "harshith@example.com"

    # Duplicate email rejected
    dup = client.post(
        "/api/v1/auth/signup",
        json={"email": "harshith@example.com", "password": "AnotherPassword123!"},
    )
    assert dup.status_code == 409


def test_generic_error_mode(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    client.post(
        "/api/v1/auth/signup",
        json={"email": "user@example.com", "password": "StrongPassword123!"},
    )
    monkeypatch.setattr(settings, "EXPOSE_AUTH_ERROR_DETAILS", False)

    bad_email = client.post(
        "/api/v1/auth/login/email",
        json={"email": "other@example.com", "password": "StrongPassword123!"},
    )
    bad_pw = client.post(
        "/api/v1/auth/login/email",
        json={"email": "user@example.com", "password": "WrongPassword"},
    )
    assert bad_email.status_code == 401
    assert bad_pw.status_code == 401
    assert bad_email.json()["detail"] == "Invalid credentials"
    assert bad_pw.json()["detail"] == "Invalid credentials"


def test_phone_signup_login_and_errors(client: TestClient) -> None:
    signup = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "Phone User",
            "phone_number": "+91 98765-43210",
            "password": "PhonePassword123!",
        },
    )
    assert signup.status_code == 201
    assert signup.json()["user"]["phone_number"] == "+919876543210"

    bad_phone = client.post(
        "/api/v1/auth/login/phone",
        json={"phone_number": "+919000000000", "password": "PhonePassword123!"},
    )
    assert bad_phone.status_code == 401
    assert bad_phone.json()["detail"] == "Incorrect phone number"

    bad_pw = client.post(
        "/api/v1/auth/login/phone",
        json={"phone_number": "+919876543210", "password": "wrong"},
    )
    assert bad_pw.status_code == 401
    assert bad_pw.json()["detail"] == "Incorrect password"

    ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "+91 98765 43210", "password": "PhonePassword123!"},
    )
    assert ok.status_code == 200
    assert ok.json()["user"]["phone_number"] == "+919876543210"


def test_phone_otp_flow(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "OTP_DEBUG_RETURN_CODE", True)
    req = client.post(
        "/api/v1/auth/phone/otp/request",
        json={"phone_number": "+91 98765 11111"},
    )
    assert req.status_code == 200
    dev_otp = req.json()["dev_otp"]
    assert dev_otp and len(dev_otp) == 6

    # Wrong OTP code
    wrong = client.post(
        "/api/v1/auth/phone/otp/verify",
        json={"phone_number": "+919876511111", "code": "000000"},
    )
    assert wrong.status_code == 401
    assert wrong.json()["detail"] == "Incorrect OTP code"

    # Correct OTP code auto-creates and verifies phone user
    ok = client.post(
        "/api/v1/auth/phone/otp/verify",
        json={
            "phone_number": "+919876511111",
            "code": dev_otp,
            "full_name": "OTP User",
        },
    )
    assert ok.status_code == 200
    assert ok.json()["user"]["is_phone_verified"] is True
    assert ok.json()["user"]["full_name"] == "OTP User"

    # Reusing the same OTP fails
    reused = client.post(
        "/api/v1/auth/phone/otp/verify",
        json={"phone_number": "+919876511111", "code": dev_otp},
    )
    assert reused.status_code == 401

    # Expired OTP rejected
    req2 = client.post(
        "/api/v1/auth/phone/otp/request",
        json={"phone_number": "+919876511111"},
    )
    code2 = req2.json()["dev_otp"]
    otp_row = db_session.scalar(
        select(PhoneOTP)
        .where(PhoneOTP.phone_number == "+919876511111", PhoneOTP.is_used.is_(False))
        .order_by(PhoneOTP.created_at.desc())
    )
    assert otp_row is not None
    otp_row.expires_at = datetime.now(UTC) - timedelta(seconds=10)
    db_session.commit()

    expired = client.post(
        "/api/v1/auth/phone/otp/verify",
        json={"phone_number": "+919876511111", "code": code2},
    )
    assert expired.status_code == 401
    assert expired.json()["detail"] == "OTP code expired"


def test_me_and_logout_via_cookie_and_bearer(client: TestClient) -> None:
    unauth = client.get("/api/v1/auth/me")
    assert unauth.status_code == 401

    signup = client.post(
        "/api/v1/auth/signup",
        json={"email": "me@example.com", "password": "StrongPassword123!"},
    )
    token = signup.json()["access_token"]

    # Cookie works automatically via TestClient cookie jar
    me_cookie = client.get("/api/v1/auth/me")
    assert me_cookie.status_code == 200
    assert me_cookie.json()["email"] == "me@example.com"

    # Logout clears cookie
    out = client.post("/api/v1/auth/logout")
    assert out.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401

    # Bearer token still works for API clients
    me_bearer = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_bearer.status_code == 200
    assert me_bearer.json()["email"] == "me@example.com"


def test_oauth_providers_and_unconfigured_redirect(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_SECRET", "")

    providers = client.get("/api/v1/auth/oauth/providers")
    assert providers.status_code == 200
    assert providers.json()["google"] is False
    assert providers.json()["github"] is False

    assert client.get("/api/v1/auth/oauth/google/login").status_code == 503
    assert client.get("/api/v1/auth/oauth/github/login").status_code == 503


def test_google_oauth_callback_success_and_error(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-google-id")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "test-google-secret")

    # Bad state rejected
    bad_state = client.get(
        "/api/v1/auth/oauth/google/callback?code=abc&state=forged"
    )
    assert bad_state.status_code == 302
    assert "error=invalid_state" in bad_state.headers["location"]

    # Valid state + mocked profile succeeds and sets session cookie
    state, nonce = create_oauth_state_token("google")
    client.cookies.set(settings.OAUTH_STATE_COOKIE_NAME, nonce)

    fake_profile = OAuthProfile(
        provider="google",
        provider_user_id="google-123",
        email="oauthuser@example.com",
        email_verified=True,
        full_name="OAuth User",
        avatar_url="https://example.com/avatar.png",
    )
    with patch(
        "app.api.routes.auth.fetch_google_profile",
        new=AsyncMock(return_value=fake_profile),
    ):
        ok = client.get(
            f"/api/v1/auth/oauth/google/callback?code=valid-code&state={state}"
        )

    assert ok.status_code == 302
    assert ok.headers["location"] == settings.FRONTEND_SUCCESS_REDIRECT
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "oauthuser@example.com"
    assert "google" in me.json()["auth_providers"]

    # OAuth-only account attempting password login gets helpful message
    pw_attempt = client.post(
        "/api/v1/auth/login/email",
        json={"email": "oauthuser@example.com", "password": "any-password"},
    )
    assert pw_attempt.status_code == 401
    assert "Google" in pw_attempt.json()["detail"]


def test_github_oauth_callback_links_existing_verified_email(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "GITHUB_CLIENT_ID", "test-gh-id")
    monkeypatch.setattr(settings, "GITHUB_CLIENT_SECRET", "test-gh-secret")

    # Pre-create account with same email
    client.post(
        "/api/v1/auth/signup",
        json={"email": "dev@example.com", "password": "StrongPassword123!"},
    )

    state, nonce = create_oauth_state_token("github")
    client.cookies.set(settings.OAUTH_STATE_COOKIE_NAME, nonce)

    fake_profile = OAuthProfile(
        provider="github",
        provider_user_id="gh-999",
        email="dev@example.com",
        email_verified=True,
        full_name="Dev User",
        avatar_url="https://example.com/gh.png",
    )
    with patch(
        "app.api.routes.auth.fetch_github_profile",
        new=AsyncMock(return_value=fake_profile),
    ):
        ok = client.get(
            f"/api/v1/auth/oauth/github/callback?code=gh-code&state={state}"
        )

    assert ok.status_code == 302
    assert ok.headers["location"] == settings.FRONTEND_SUCCESS_REDIRECT
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert sorted(me.json()["auth_providers"]) == ["email", "github"]
