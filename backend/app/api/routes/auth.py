from pathlib import Path
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import IS_VERCEL, _is_localhost_url, settings
from app.core.database import get_db
from app.core.logging import get_logger
from app.core.security import (
    create_access_token,
    create_oauth_state_token,
    hash_password,
    verify_oauth_state_token,
    verify_password,
)
from app.core.storage import (
    delete_from_supabase_storage,
    is_supabase_storage_configured,
    resolve_stored_file,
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


def _request_public_origin(request: Request) -> str | None:
    host = (
        request.headers.get("x-forwarded-host")
        or request.headers.get("host")
        or request.url.netloc
        or ""
    ).split(",")[0].strip()
    if not host:
        return None
    hostname = host.split(":")[0].lower()
    if hostname in {"localhost", "127.0.0.1", "testserver"}:
        return None
    proto = (
        request.headers.get("x-forwarded-proto")
        or request.url.scheme
        or "https"
    ).split(",")[0].strip()
    return f"{proto}://{host}".rstrip("/")


def _resolve_oauth_redirect_uri(request: Request, configured_uri: str, provider: str) -> str:
    if configured_uri and not _is_localhost_url(configured_uri):
        return configured_uri
    origin = _request_public_origin(request)
    if origin:
        return f"{origin}{settings.API_V1_PREFIX}/auth/oauth/{provider}/callback"
    return configured_uri


def _resolve_frontend_redirect(request: Request, configured_url: str, fallback_path: str) -> str:
    if configured_url and not _is_localhost_url(configured_url):
        return configured_url
    origin = _request_public_origin(request)
    if origin:
        return f"{origin}/{fallback_path.lstrip('/')}"
    return configured_url


def _oauth_error_redirect(provider: str, reason: str, request: Request | None = None) -> RedirectResponse:
    params = urlencode({"error": reason, "provider": provider})
    login_url = (
        _resolve_frontend_redirect(request, settings.FRONTEND_LOGIN_URL, "login.html")
        if request is not None
        else settings.FRONTEND_LOGIN_URL
    )
    redirect = RedirectResponse(
        url=f"{login_url}?{params}",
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
    otp_message = (
        "OTP generated. Configure an SMS provider or enable OTP_DEBUG_RETURN_CODE for staging demos."
        if IS_VERCEL and not include_dev_code
        else "OTP generated. Check server logs or dev banner for your verification code."
    )
    return PhoneOTPResponse(
        message=otp_message,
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
def google_oauth_login(request: Request) -> RedirectResponse:
    if not settings.google_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )
    state, nonce = create_oauth_state_token("google")
    redirect_uri = _resolve_oauth_redirect_uri(request, settings.GOOGLE_REDIRECT_URI, "google")
    redirect = RedirectResponse(
        url=build_google_authorize_url(state, redirect_uri=redirect_uri),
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
        return _oauth_error_redirect("google", "access_denied", request=request)
    cookie_nonce = request.cookies.get(settings.OAUTH_STATE_COOKIE_NAME)
    if not code or not verify_oauth_state_token(state, cookie_nonce, "google"):
        return _oauth_error_redirect("google", "invalid_state", request=request)
    if not settings.google_oauth_enabled:
        return _oauth_error_redirect("google", "provider_not_configured", request=request)

    redirect_uri = _resolve_oauth_redirect_uri(request, settings.GOOGLE_REDIRECT_URI, "google")
    try:
        profile = await fetch_google_profile(code, redirect_uri=redirect_uri)
    except OAuthError as exc:
        logger.warning("Google OAuth error: %s", exc)
        return _oauth_error_redirect("google", "oauth_failed", request=request)

    user = get_or_create_oauth_user(db, profile)
    token, max_age = create_access_token(subject=user.id)
    success_url = _resolve_frontend_redirect(request, settings.FRONTEND_SUCCESS_REDIRECT, "home.html")
    redirect = RedirectResponse(
        url=success_url,
        status_code=status.HTTP_302_FOUND,
    )
    redirect.delete_cookie(key=settings.OAUTH_STATE_COOKIE_NAME, path="/")
    _set_auth_cookie(redirect, token, max_age)
    return redirect


@router.get("/oauth/github/login")
def github_oauth_login(request: Request) -> RedirectResponse:
    if not settings.github_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
        )
    state, nonce = create_oauth_state_token("github")
    redirect_uri = _resolve_oauth_redirect_uri(request, settings.GITHUB_REDIRECT_URI, "github")
    redirect = RedirectResponse(
        url=build_github_authorize_url(state, redirect_uri=redirect_uri),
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
        return _oauth_error_redirect("github", "access_denied", request=request)
    cookie_nonce = request.cookies.get(settings.OAUTH_STATE_COOKIE_NAME)
    if not code or not verify_oauth_state_token(state, cookie_nonce, "github"):
        return _oauth_error_redirect("github", "invalid_state", request=request)
    if not settings.github_oauth_enabled:
        return _oauth_error_redirect("github", "provider_not_configured", request=request)

    redirect_uri = _resolve_oauth_redirect_uri(request, settings.GITHUB_REDIRECT_URI, "github")
    try:
        profile = await fetch_github_profile(code, redirect_uri=redirect_uri)
    except OAuthError as exc:
        logger.warning("GitHub OAuth error: %s", exc)
        return _oauth_error_redirect("github", "oauth_failed", request=request)

    user = get_or_create_oauth_user(db, profile)
    token, max_age = create_access_token(subject=user.id)
    success_url = _resolve_frontend_redirect(request, settings.FRONTEND_SUCCESS_REDIRECT, "home.html")
    redirect = RedirectResponse(
        url=success_url,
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
async def delete_account(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    # Delete user's meetings, tasks, and stored audio files (both local & Supabase Storage)
    user_meetings = db.query(Meeting).filter(Meeting.user_id == current_user.id).all()
    for mtg in user_meetings:
        if mtg.audio_filename:
            audio_path = resolve_stored_file(mtg.audio_filename, settings.UPLOAD_DIR)
            if audio_path and audio_path.exists():
                try:
                    audio_path.unlink()
                except OSError:
                    pass
            if is_supabase_storage_configured():
                await delete_from_supabase_storage(f"meetings/{Path(mtg.audio_filename).name}")
        db.query(Task).filter(Task.meeting_id == mtg.id).delete()
        db.delete(mtg)

    # Delete avatar file if stored locally or in Supabase Storage
    if current_user.avatar_url:
        if "/avatar/" in current_user.avatar_url:
            av_name = Path(current_user.avatar_url.split("/avatar/")[-1]).name
            av_path = resolve_stored_file(av_name, settings.UPLOAD_DIR, subdir="avatars")
            if av_path and av_path.exists():
                try:
                    av_path.unlink()
                except OSError:
                    pass
        elif "/avatars/" in current_user.avatar_url and is_supabase_storage_configured():
            av_name = Path(current_user.avatar_url.split("/avatars/")[-1].split("?")[0]).name
            await delete_from_supabase_storage(f"avatars/{av_name}")

    db.query(Task).filter(Task.user_id == current_user.id).delete()
    db.query(UserSettings).filter(UserSettings.user_id == current_user.id).delete()
    db.delete(current_user)
    db.commit()
    _clear_auth_cookie(response)
    return MessageResponse(message="Account deleted permanently.")
