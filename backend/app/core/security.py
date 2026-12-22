import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from app.core.config import settings

# Scrypt parameters (RFC 7914 recommended interactive baseline)
_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 64


def hash_password(password: str) -> str:
    """Hash a password using Python stdlib scrypt with a random salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    salt_b64 = base64.urlsafe_b64encode(salt).decode("ascii")
    derived_b64 = base64.urlsafe_b64encode(derived).decode("ascii")
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt_b64}${derived_b64}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    """Verify a plaintext password against a stored scrypt hash in constant time."""
    if not stored_hash:
        return False
    try:
        algo, n_s, r_s, p_s, salt_b64, expected_b64 = stored_hash.split("$", 5)
        if algo != "scrypt":
            return False
        salt = base64.urlsafe_b64decode(salt_b64.encode("ascii"))
        expected = base64.urlsafe_b64decode(expected_b64.encode("ascii"))
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=len(expected),
        )
        return hmac.compare_digest(derived, expected)
    except (ValueError, TypeError):
        return False


def generate_otp_code(length: int = 6) -> str:
    """Generate a cryptographically secure numeric OTP."""
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def hash_otp_code(phone_number: str, code: str) -> str:
    """Compute a keyed HMAC-SHA256 digest of a phone OTP (never stored in plaintext)."""
    message = f"{phone_number}:{code}".encode("utf-8")
    key = settings.JWT_SECRET_KEY.encode("utf-8")
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def verify_otp_hash(phone_number: str, code: str, stored_hash: str) -> bool:
    computed = hash_otp_code(phone_number, code)
    return hmac.compare_digest(computed, stored_hash)


def create_access_token(
    subject: str,
    expires_minutes: int | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> tuple[str, int]:
    """Create a signed JWT access token and return (token, expires_in_seconds)."""
    minutes = (
        expires_minutes
        if expires_minutes is not None
        else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    now = datetime.now(UTC)
    expire = now + timedelta(minutes=minutes)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    if extra_claims:
        payload.update(extra_claims)
    token = jwt.encode(
        payload,
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )
    return token, minutes * 60


def decode_access_token(token: str) -> dict[str, Any] | None:
    """Decode and validate an access JWT, rejecting tokens of any other type."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.PyJWTError:
        return None
    if payload.get("type") != "access" or not payload.get("sub"):
        return None
    return payload


def create_oauth_state_token(provider: str) -> tuple[str, str]:
    """Create a signed OAuth CSRF state JWT and return (state_token, nonce)."""
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(UTC)
    expire = now + timedelta(seconds=settings.OAUTH_STATE_EXPIRE_SECONDS)
    payload = {
        "type": "oauth_state",
        "provider": provider,
        "nonce": nonce,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    token = jwt.encode(
        payload,
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )
    return token, nonce


def verify_oauth_state_token(
    state_token: str | None,
    cookie_nonce: str | None,
    expected_provider: str,
) -> bool:
    """Verify signed OAuth state matches both provider and the HTTP-only nonce cookie."""
    if not state_token or not cookie_nonce:
        return False
    try:
        payload = jwt.decode(
            state_token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.PyJWTError:
        return False
    if payload.get("type") != "oauth_state":
        return False
    if payload.get("provider") != expected_provider:
        return False
    token_nonce = payload.get("nonce")
    if not isinstance(token_nonce, str):
        return False
    return hmac.compare_digest(token_nonce, cookie_nonce)
