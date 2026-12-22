from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.logging import get_logger
from app.core.security import (
    create_access_token,
    create_oauth_state_token,
    hash_password,
    verify_oauth_state_token,
    verify_password,
)
from app.models.meeting import Meeting, UserSettings
from app.models.task import Task
from app.models.user import User
from app.schemas.meeting import ChangePasswordRequest
from app.schemas.auth import (
    AuthResponse,
    EmailLoginRequest,
    LoginRequest,
    MessageResponse,
    OAuthProvidersResponse,
    PhoneLoginRequest,
    PhoneOTPRequest,
    PhoneOTPResponse,
    PhoneOTPVerifyRequest,
    SignupRequest,
    UserResponse,
)
from app.services.auth_service import (
    authenticate_unified,
    authenticate_with_email,
    authenticate_with_phone,
    build_auth_response,
    create_phone_otp,
    get_or_create_oauth_user,
    register_user,
    serialize_user,
    verify_phone_otp_and_get_user,
)
from app.services.oauth_service import (
    OAuthError,
    build_github_authorize_url,
    build_google_authorize_url,
    fetch_github_profile,
    fetch_google_profile,
)

logger = get_logger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])


def _set_auth_cookie(response: Response, token: str, max_age: int) -> None:
    response.set_cookie(
        key=settings.ACCESS_TOKEN_COOKIE_NAME,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        path="/",
    )


def _clear_auth_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.ACCESS_TOKEN_COOKIE_NAME,
        path="/",
    )


def _oauth_error_redirect(provider: str, reason: str) -> RedirectResponse:
    params = urlencode({"error": reason, "provider": provider})
    redirect = RedirectResponse(
        url=f"{settings.FRONTEND_LOGIN_URL}?{params}",
        status_code=status.HTTP_302_FOUND,
    )
    redirect.delete_cookie(key=settings.OAUTH_STATE_COOKIE_NAME, path="/")
    return redirect


@router.get("/oauth/providers", response_model=OAuthProvidersResponse)
def list_auth_providers() -> OAuthProvidersResponse:
    return OAuthProvidersResponse(
        google=settings.google_oauth_enabled,
        github=settings.github_oauth_enabled,
        phone_password=True,
        phone_otp=True,
        phone_otp_delivery=settings.SMS_PROVIDER,
    )


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(
    payload: SignupRequest,
    response: Response,
    auto_login: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = register_user(
        db,
        full_name=payload.full_name,
        email=str(payload.email) if payload.email else None,
        phone_number=payload.phone_number,
        password=payload.password,
    )
    auth_resp = build_auth_response(user)
    if auto_login:
        _set_auth_cookie(response, auth_resp.access_token, auth_resp.expires_in)
    else:
        _clear_auth_cookie(response)
    return auth_resp


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = authenticate_unified(
        db,
        identifier=payload.identifier,
        email=str(payload.email) if payload.email else None,
        phone_number=payload.phone_number,
        password=payload.password,
    )
    auth_resp = build_auth_response(user)
    _set_auth_cookie(response, auth_resp.access_token, auth_resp.expires_in)
    return auth_resp


@router.post("/login/email", response_model=AuthResponse)
def login_email(
    payload: EmailLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = authenticate_with_email(
        db, email=str(payload.email), password=payload.password
    )
    auth_resp = build_auth_response(user)
    _set_auth_cookie(response, auth_resp.access_token, auth_resp.expires_in)
    return auth_resp


@router.post("/login/phone", response_model=AuthResponse)
def login_phone(
    payload: PhoneLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = authenticate_with_phone(
        db, phone_number=payload.phone_number, password=payload.password
    )
    auth_resp = build_auth_response(user)
    _set_auth_cookie(response, auth_resp.access_token, auth_resp.expires_in)
    return auth_resp


@router.post("/phone/otp/request", response_model=PhoneOTPResponse)
def request_phone_otp(
    payload: PhoneOTPRequest,
    db: Session = Depends(get_db),
) -> PhoneOTPResponse:
    norm_phone, code, expires_in = create_phone_otp(
        db, phone_number=payload.phone_number
    )
    include_dev_code = (
        settings.OTP_DEBUG_RETURN_CODE and settings.ENVIRONMENT != "production"
    )
    return PhoneOTPResponse(
        message="OTP generated. Check server console logs in dev mode.",
        phone_number=norm_phone,
        expires_in_seconds=expires_in,
        delivery_channel=settings.SMS_PROVIDER,
        dev_otp=code if include_dev_code else None,
    )


@router.post("/phone/otp/verify", response_model=AuthResponse)
def verify_phone_otp(
    payload: PhoneOTPVerifyRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = verify_phone_otp_and_get_user(
        db,
        phone_number=payload.phone_number,
        code=payload.code,
        full_name=payload.full_name,
        auto_signup=payload.auto_signup,
    )
    auth_resp = build_auth_response(user)
    _set_auth_cookie(response, auth_resp.access_token, auth_resp.expires_in)
    return auth_resp


@router.get("/oauth/google/login")
def google_oauth_login() -> RedirectResponse:
    if not settings.google_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )
    state, nonce = create_oauth_state_token("google")
    redirect = RedirectResponse(
        url=build_google_authorize_url(state),
        status_code=status.HTTP_302_FOUND,
    )
    redirect.set_cookie(
        key=settings.OAUTH_STATE_COOKIE_NAME,
        value=nonce,
        max_age=settings.OAUTH_STATE_EXPIRE_SECONDS,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )
    return redirect


@router.get("/oauth/google/callback")
async def google_oauth_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    if error:
        return _oauth_error_redirect("google", "access_denied")
    cookie_nonce = request.cookies.get(settings.OAUTH_STATE_COOKIE_NAME)
    if not code or not verify_oauth_state_token(state, cookie_nonce, "google"):
        return _oauth_error_redirect("google", "invalid_state")
    if not settings.google_oauth_enabled:
        return _oauth_error_redirect("google", "provider_not_configured")

    try:
        profile = await fetch_google_profile(code)
    except OAuthError as exc:
        logger.warning("Google OAuth error: %s", exc)
        return _oauth_error_redirect("google", "oauth_failed")

    user = get_or_create_oauth_user(db, profile)
    token, max_age = create_access_token(subject=user.id)
    redirect = RedirectResponse(
        url=settings.FRONTEND_SUCCESS_REDIRECT,
        status_code=status.HTTP_302_FOUND,
    )
    redirect.delete_cookie(key=settings.OAUTH_STATE_COOKIE_NAME, path="/")
    _set_auth_cookie(redirect, token, max_age)
    return redirect


@router.get("/oauth/github/login")
def github_oauth_login() -> RedirectResponse:
    if not settings.github_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
        )
    state, nonce = create_oauth_state_token("github")
    redirect = RedirectResponse(
        url=build_github_authorize_url(state),
        status_code=status.HTTP_302_FOUND,
    )
    redirect.set_cookie(
        key=settings.OAUTH_STATE_COOKIE_NAME,
        value=nonce,
        max_age=settings.OAUTH_STATE_EXPIRE_SECONDS,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )
    return redirect


@router.get("/oauth/github/callback")
async def github_oauth_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    if error:
        return _oauth_error_redirect("github", "access_denied")
    cookie_nonce = request.cookies.get(settings.OAUTH_STATE_COOKIE_NAME)
    if not code or not verify_oauth_state_token(state, cookie_nonce, "github"):
        return _oauth_error_redirect("github", "invalid_state")
    if not settings.github_oauth_enabled:
        return _oauth_error_redirect("github", "provider_not_configured")

    try:
        profile = await fetch_github_profile(code)
    except OAuthError as exc:
        logger.warning("GitHub OAuth error: %s", exc)
        return _oauth_error_redirect("github", "oauth_failed")

    user = get_or_create_oauth_user(db, profile)
    token, max_age = create_access_token(subject=user.id)
    redirect = RedirectResponse(
        url=settings.FRONTEND_SUCCESS_REDIRECT,
        status_code=status.HTTP_302_FOUND,
    )
    redirect.delete_cookie(key=settings.OAUTH_STATE_COOKIE_NAME, path="/")
    _set_auth_cookie(redirect, token, max_age)
    return redirect


@router.post("/logout", response_model=MessageResponse)
def logout(response: Response) -> MessageResponse:
    _clear_auth_cookie(response)
    return MessageResponse(message="Logged out successfully")


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    return serialize_user(current_user)


@router.post("/change-password", response_model=MessageResponse)
def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    if current_user.hashed_password and not verify_password(
        payload.current_password, current_user.hashed_password
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    current_user.hashed_password = hash_password(payload.new_password)
    db.commit()
    return MessageResponse(message="Password updated securely.")


@router.delete("/account", response_model=MessageResponse)
def delete_account(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    from pathlib import Path

    from app.core.storage import resolve_stored_file

    # Delete user's meetings, tasks, and stored audio files cleanly
    user_meetings = db.query(Meeting).filter(Meeting.user_id == current_user.id).all()
    for mtg in user_meetings:
        if mtg.audio_filename:
            audio_path = resolve_stored_file(mtg.audio_filename, settings.UPLOAD_DIR)
            if audio_path and audio_path.exists():
                try:
                    audio_path.unlink()
                except OSError:
                    pass
        db.query(Task).filter(Task.meeting_id == mtg.id).delete()
        db.delete(mtg)

    # Delete avatar file if stored locally
    if current_user.avatar_url and "/avatar/" in current_user.avatar_url:
        av_name = Path(current_user.avatar_url.split("/avatar/")[-1]).name
        av_path = resolve_stored_file(av_name, settings.UPLOAD_DIR, subdir="avatars")
        if av_path and av_path.exists():
            try:
                av_path.unlink()
            except OSError:
                pass

    db.query(Task).filter(Task.user_id == current_user.id).delete()
    db.query(UserSettings).filter(UserSettings.user_id == current_user.id).delete()
    db.delete(current_user)
    db.commit()
    _clear_auth_cookie(response)
    return MessageResponse(message="Account deleted permanently.")
