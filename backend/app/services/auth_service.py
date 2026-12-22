import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import (
    create_access_token,
    generate_otp_code,
    hash_otp_code,
    hash_password,
    verify_otp_hash,
    verify_password,
)
from app.models.user import OAuthAccount, PhoneOTP, User
from app.schemas.auth import AuthResponse, UserResponse

logger = get_logger(__name__)

_PHONE_CLEAN_RE = re.compile(r"[^\d+]")
_DIGITS_ONLY_RE = re.compile(r"^\+?[1-9]\d{6,14}$")


@dataclass
class OAuthProfile:
    provider: str  # "google" | "github"
    provider_user_id: str
    email: str | None
    email_verified: bool
    full_name: str | None
    avatar_url: str | None


def normalize_email(email: str) -> str:
    return email.strip().lower()


def normalize_phone(phone: str) -> str:
    """Normalize a phone number to E.164-like '+<digits>' format and validate length."""
    cleaned = _PHONE_CLEAN_RE.sub("", phone.strip())
    if cleaned.count("+") > 1 or ("+" in cleaned and not cleaned.startswith("+")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format",
        )
    if not _DIGITS_ONLY_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format",
        )
    return cleaned if cleaned.startswith("+") else f"+{cleaned}"


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _auth_error(specific_message: str) -> HTTPException:
    detail = (
        specific_message
        if settings.EXPOSE_AUTH_ERROR_DETAILS
        else "Invalid credentials"
    )
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)


def serialize_user(user: User) -> UserResponse:
    providers: list[str] = []
    if user.hashed_password:
        if user.email:
            providers.append("email")
        if user.phone_number:
            providers.append("phone")
    for acct in user.oauth_accounts:
        if acct.provider not in providers:
            providers.append(acct.provider)

    return UserResponse(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone_number=user.phone_number,
        avatar_url=user.avatar_url,
        is_active=user.is_active,
        is_email_verified=user.is_email_verified,
        is_phone_verified=user.is_phone_verified,
        auth_providers=providers,
        created_at=user.created_at,
    )


def build_auth_response(user: User) -> AuthResponse:
    token, expires_in = create_access_token(subject=user.id)
    return AuthResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=serialize_user(user),
    )


def register_user(
    db: Session,
    *,
    password: str,
    email: str | None = None,
    phone_number: str | None = None,
    full_name: str | None = None,
) -> User:
    norm_email = normalize_email(email) if email else None
    norm_phone = normalize_phone(phone_number) if phone_number else None

    if not norm_email and not norm_phone:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either email or phone number is required",
        )

    if norm_email:
        existing_email = db.scalar(select(User).where(User.email == norm_email))
        if existing_email:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists",
            )

    if norm_phone:
        existing_phone = db.scalar(
            select(User).where(User.phone_number == norm_phone)
        )
        if existing_phone:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this phone number already exists",
            )

    user = User(
        full_name=full_name.strip() if full_name else None,
        email=norm_email,
        phone_number=norm_phone,
        hashed_password=hash_password(password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_with_email(db: Session, *, email: str, password: str) -> User:
    norm_email = normalize_email(email)
    user = db.scalar(select(User).where(User.email == norm_email))
    if not user:
        raise _auth_error("Incorrect email")
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )
    if not user.hashed_password:
        oauth_names = ", ".join(acct.provider.title() for acct in user.oauth_accounts)
        if settings.EXPOSE_AUTH_ERROR_DETAILS and oauth_names:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Incorrect password. This account uses {oauth_names} login.",
            )
        raise _auth_error("Incorrect password")
    if not verify_password(password, user.hashed_password):
        raise _auth_error("Incorrect password")
    return user


def authenticate_with_phone(db: Session, *, phone_number: str, password: str) -> User:
    norm_phone = normalize_phone(phone_number)
    user = db.scalar(select(User).where(User.phone_number == norm_phone))
    if not user:
        raise _auth_error("Incorrect phone number")
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )
    if not user.hashed_password or not verify_password(password, user.hashed_password):
        raise _auth_error("Incorrect password")
    return user


def authenticate_unified(
    db: Session,
    *,
    password: str,
    identifier: str | None = None,
    email: str | None = None,
    phone_number: str | None = None,
) -> User:
    if email:
        return authenticate_with_email(db, email=email, password=password)
    if phone_number:
        return authenticate_with_phone(db, phone_number=phone_number, password=password)
    if identifier:
        trimmed = identifier.strip()
        if "@" in trimmed:
            return authenticate_with_email(db, email=trimmed, password=password)
        return authenticate_with_phone(db, phone_number=trimmed, password=password)
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Provide email or phone number",
    )


def create_phone_otp(db: Session, *, phone_number: str) -> tuple[str, str, int]:
    """Generate and persist a hashed 6-digit OTP; deliver via console in OSS dev mode."""
    norm_phone = normalize_phone(phone_number)

    # Invalidate any previously active OTPs for this phone number.
    active_otps = db.scalars(
        select(PhoneOTP).where(
            PhoneOTP.phone_number == norm_phone,
            PhoneOTP.is_used.is_(False),
        )
    ).all()
    for prev in active_otps:
        prev.is_used = True

    code = generate_otp_code(6)
    expires_at = datetime.now(UTC) + timedelta(seconds=settings.OTP_EXPIRE_SECONDS)
    otp = PhoneOTP(
        phone_number=norm_phone,
        code_hash=hash_otp_code(norm_phone, code),
        expires_at=expires_at,
    )
    db.add(otp)
    db.commit()

    # Free & open-source default: log OTP to server console.
    # Replace this hook with an SMS gateway (Twilio/MSG91/AWS SNS) when needed.
    logger.info(
        "[DEV SMS CONSOLE] OTP for %s is %s (expires in %ss)",
        norm_phone,
        code,
        settings.OTP_EXPIRE_SECONDS,
    )
    return norm_phone, code, settings.OTP_EXPIRE_SECONDS


def verify_phone_otp_and_get_user(
    db: Session,
    *,
    phone_number: str,
    code: str,
    full_name: str | None = None,
    auto_signup: bool = True,
) -> User:
    norm_phone = normalize_phone(phone_number)
    otp = db.scalar(
        select(PhoneOTP)
        .where(
            PhoneOTP.phone_number == norm_phone,
            PhoneOTP.is_used.is_(False),
        )
        .order_by(PhoneOTP.created_at.desc())
    )
    if not otp:
        raise _auth_error("Incorrect phone number or no active OTP code")

    if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
        otp.is_used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed attempts. Request a new OTP code.",
        )

    if _as_utc(otp.expires_at) < datetime.now(UTC):
        otp.is_used = True
        db.commit()
        raise _auth_error("OTP code expired")

    if not verify_otp_hash(norm_phone, code.strip(), otp.code_hash):
        otp.attempts += 1
        if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
            otp.is_used = True
        db.commit()
        raise _auth_error("Incorrect OTP code")

    otp.is_used = True

    user = db.scalar(select(User).where(User.phone_number == norm_phone))
    if not user:
        if not auto_signup:
            db.commit()
            raise _auth_error("Incorrect phone number")
        user = User(
            phone_number=norm_phone,
            full_name=full_name.strip() if full_name else None,
            is_phone_verified=True,
        )
        db.add(user)
    else:
        if not user.is_active:
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is disabled",
            )
        user.is_phone_verified = True
        if full_name and not user.full_name:
            user.full_name = full_name.strip()

    db.commit()
    db.refresh(user)
    return user


def get_or_create_oauth_user(db: Session, profile: OAuthProfile) -> User:
    existing_link = db.scalar(
        select(OAuthAccount).where(
            OAuthAccount.provider == profile.provider,
            OAuthAccount.provider_user_id == profile.provider_user_id,
        )
    )
    if existing_link:
        user = existing_link.user
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is disabled",
            )
        if profile.full_name and not user.full_name:
            user.full_name = profile.full_name
        if profile.avatar_url and not user.avatar_url:
            user.avatar_url = profile.avatar_url
        db.commit()
        db.refresh(user)
        return user

    norm_email = normalize_email(profile.email) if profile.email else None
    user: User | None = None

    # Only auto-link by email when the OAuth provider verified ownership.
    if norm_email and profile.email_verified:
        user = db.scalar(select(User).where(User.email == norm_email))

    if user:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is disabled",
            )
        user.is_email_verified = True
        if profile.full_name and not user.full_name:
            user.full_name = profile.full_name
        if profile.avatar_url and not user.avatar_url:
            user.avatar_url = profile.avatar_url
    else:
        user = User(
            full_name=profile.full_name,
            email=norm_email if (norm_email and profile.email_verified) else None,
            avatar_url=profile.avatar_url,
            is_email_verified=bool(norm_email and profile.email_verified),
        )
        db.add(user)
        db.flush()

    link = OAuthAccount(
        user_id=user.id,
        provider=profile.provider,
        provider_user_id=profile.provider_user_id,
        provider_email=norm_email,
    )
    db.add(link)
    db.commit()
    db.refresh(user)
    return user
