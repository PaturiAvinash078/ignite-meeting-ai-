from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


class SignupRequest(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    email: EmailStr | None = None
    phone_number: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def require_email_or_phone(self) -> "SignupRequest":
        if not self.email and not self.phone_number:
            raise ValueError("Either email or phone_number is required.")
        return self


class LoginRequest(BaseModel):
    """Unified login payload supporting email or phone number + password."""

    identifier: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = None
    phone_number: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=1, max_length=128)

    @model_validator(mode="after")
    def require_login_identifier(self) -> "LoginRequest":
        if not (self.identifier or self.email or self.phone_number):
            raise ValueError("Provide identifier, email, or phone_number.")
        return self


class EmailLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class PhoneLoginRequest(BaseModel):
    phone_number: str = Field(min_length=7, max_length=32)
    password: str = Field(min_length=1, max_length=128)


class PhoneOTPRequest(BaseModel):
    phone_number: str = Field(min_length=7, max_length=32)


class PhoneOTPVerifyRequest(BaseModel):
    phone_number: str = Field(min_length=7, max_length=32)
    code: str = Field(min_length=4, max_length=10)
    full_name: str | None = Field(default=None, max_length=120)
    auto_signup: bool = True


class PhoneOTPResponse(BaseModel):
    message: str
    phone_number: str
    expires_in_seconds: int
    delivery_channel: Literal["console"] = "console"
    dev_otp: str | None = None


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str | None = None
    email: str | None = None
    phone_number: str | None = None
    avatar_url: str | None = None
    is_active: bool
    is_email_verified: bool
    is_phone_verified: bool
    auth_providers: list[str] = Field(default_factory=list)
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class OAuthProvidersResponse(BaseModel):
    google: bool
    github: bool
    phone_password: bool = True
    phone_otp: bool = True
    phone_otp_delivery: str = "console"


class MessageResponse(BaseModel):
    message: str
