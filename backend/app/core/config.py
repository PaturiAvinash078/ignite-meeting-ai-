from functools import lru_cache
import os
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.storage import get_default_database_url

DEFAULT_DEV_SECRET = "dev-only-change-this-secret-in-production"
IS_VERCEL = bool(os.environ.get("VERCEL"))
_VERCEL_HOST = (
    os.environ.get("VERCEL_PROJECT_PRODUCTION_URL")
    or os.environ.get("VERCEL_URL")
    or ""
).strip().removeprefix("https://").removeprefix("http://").rstrip("/")
VERCEL_ORIGIN = f"https://{_VERCEL_HOST}" if _VERCEL_HOST else ""


def _is_localhost_url(url: str) -> bool:
    lower = (url or "").strip().lower()
    return (
        lower.startswith("http://127.0.0.1")
        or lower.startswith("http://localhost")
        or lower.startswith("https://127.0.0.1")
        or lower.startswith("https://localhost")
    )


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # App
    APP_NAME: str = "Ignite Meeting AI"
    ENVIRONMENT: Literal["development", "staging", "production", "test"] = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    # Database (uses DATABASE_URL, or Vercel Supabase POSTGRES_URL, or local database/ignite_meeting_ai.db)
    DATABASE_URL: str = Field(
        default_factory=lambda: (
            os.environ.get("DATABASE_URL")
            or os.environ.get("POSTGRES_URL")
            or os.environ.get("POSTGRES_PRISMA_URL")
            or os.environ.get("POSTGRES_URL_NON_POOLING")
            or os.environ.get("SUPABASE_POSTGRES_URL")
            or get_default_database_url()
        )
    )

    # Security / JWT
    JWT_SECRET_KEY: str = DEFAULT_DEV_SECRET
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    ACCESS_TOKEN_COOKIE_NAME: str = "ignite_access_token"
    OAUTH_STATE_COOKIE_NAME: str = "ignite_oauth_state"
    OAUTH_STATE_EXPIRE_SECONDS: int = 600
    COOKIE_SECURE: bool = IS_VERCEL
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"

    # Auth behavior
    EXPOSE_AUTH_ERROR_DETAILS: bool = True

    # Phone OTP (free/open-source console mode by default)
    OTP_EXPIRE_SECONDS: int = 300
    OTP_MAX_ATTEMPTS: int = 5
    OTP_DEBUG_RETURN_CODE: bool = False
    SMS_PROVIDER: Literal["console"] = "console"

    # Frontend URLs & CORS
    FRONTEND_URL: str = "http://127.0.0.1:8000"
    FRONTEND_LOGIN_URL: str = "http://127.0.0.1:8000/login.html"
    FRONTEND_SUCCESS_REDIRECT: str = "http://127.0.0.1:8000/home.html"
    CORS_ORIGINS: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5500",
            "http://127.0.0.1:5500",
            "http://localhost:5501",
            "http://127.0.0.1:5501",
            "http://localhost:8080",
            "http://127.0.0.1:8080",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ]
    )

    # Google OAuth 2.0 / OIDC
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/api/v1/auth/oauth/google/callback"

    # GitHub OAuth 2.0
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    GITHUB_REDIRECT_URI: str = "http://localhost:8000/api/v1/auth/oauth/github/callback"

    # Supabase External Storage (supports both SUPABASE_SERVICE_ROLE_KEY and Vercel's SUPABASE_SECRET_KEY)
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = Field(
        default_factory=lambda: os.environ.get("SUPABASE_SECRET_KEY", "")
    )
    SUPABASE_STORAGE_BUCKET: str = "clario-media"

    # Primary Speech-to-Text & AI Summarization: STT.ai API (Whisper Large V3 Turbo)
    STT_API_KEY: str = ""
    STT_API_BASE_URL: str = "https://api.stt.ai"
    STT_MODEL: str = "large-v3-turbo"

    # Optional Fallback AI Engines (Cloud: Gemini, Groq Whisper, OpenAI Whisper; Local dev: faster-whisper)
    WHISPER_MODEL: str = "small"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GROQ_API_KEY: str = ""
    GROQ_WHISPER_MODEL: str = "whisper-large-v3-turbo"
    GROQ_LLM_MODEL: str = "llama-3.3-70b-versatile"
    OPENAI_API_KEY: str = ""
    OPENAI_WHISPER_MODEL: str = "whisper-1"
    UPLOAD_DIR: str = "uploads"

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.GOOGLE_CLIENT_ID and self.GOOGLE_CLIENT_SECRET)

    @property
    def github_oauth_enabled(self) -> bool:
        return bool(self.GITHUB_CLIENT_ID and self.GITHUB_CLIENT_SECRET)

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        # Automatically align frontend & OAuth URLs with Vercel / public deployment domain
        public_origin = VERCEL_ORIGIN
        if not public_origin and self.FRONTEND_URL and not _is_localhost_url(self.FRONTEND_URL):
            public_origin = self.FRONTEND_URL.rstrip("/")

        if public_origin:
            if _is_localhost_url(self.FRONTEND_URL):
                self.FRONTEND_URL = public_origin
            if _is_localhost_url(self.FRONTEND_LOGIN_URL):
                self.FRONTEND_LOGIN_URL = f"{public_origin}/login.html"
            if _is_localhost_url(self.FRONTEND_SUCCESS_REDIRECT):
                self.FRONTEND_SUCCESS_REDIRECT = f"{public_origin}/home.html"
            if _is_localhost_url(self.GOOGLE_REDIRECT_URI):
                self.GOOGLE_REDIRECT_URI = f"{public_origin}{self.API_V1_PREFIX}/auth/oauth/google/callback"
            if _is_localhost_url(self.GITHUB_REDIRECT_URI):
                self.GITHUB_REDIRECT_URI = f"{public_origin}{self.API_V1_PREFIX}/auth/oauth/github/callback"
            if public_origin not in self.CORS_ORIGINS:
                self.CORS_ORIGINS.append(public_origin)

        if self.ENVIRONMENT == "production":
            if not self.JWT_SECRET_KEY or self.JWT_SECRET_KEY == DEFAULT_DEV_SECRET:
                raise ValueError(
                    "JWT_SECRET_KEY must be set to a strong unique value in production."
                )
            if self.OTP_DEBUG_RETURN_CODE:
                raise ValueError(
                    "OTP_DEBUG_RETURN_CODE must be false in production."
                )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
