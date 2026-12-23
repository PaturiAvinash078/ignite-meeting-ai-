from urllib.parse import urlencode

import httpx

from app.core.config import settings
from app.services.auth_service import OAuthProfile

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

GITHUB_AUTH_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_USER_URL = "https://api.github.com/user"
GITHUB_EMAILS_URL = "https://api.github.com/user/emails"


class OAuthError(Exception):
    """Raised when an OAuth provider exchange or profile fetch fails."""


def build_google_authorize_url(state: str, redirect_uri: str | None = None) -> str:
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": redirect_uri or settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "prompt": "select_account",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


async def fetch_google_profile(code: str, redirect_uri: str | None = None) -> OAuthProfile:
    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": redirect_uri or settings.GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise OAuthError("Google token exchange failed")
        access_token = token_resp.json().get("access_token")
        if not access_token:
            raise OAuthError("Google did not return an access token")

        info_resp = await client.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if info_resp.status_code != 200:
            raise OAuthError("Failed to fetch Google user profile")
        data = info_resp.json()

    sub = data.get("sub")
    if not sub:
        raise OAuthError("Google profile missing user identifier")

    return OAuthProfile(
        provider="google",
        provider_user_id=str(sub),
        email=data.get("email"),
        email_verified=bool(data.get("email_verified", False)),
        full_name=data.get("name"),
        avatar_url=data.get("picture"),
    )


def build_github_authorize_url(state: str, redirect_uri: str | None = None) -> str:
    params = {
        "client_id": settings.GITHUB_CLIENT_ID,
        "redirect_uri": redirect_uri or settings.GITHUB_REDIRECT_URI,
        "scope": "read:user user:email",
        "state": state,
    }
    return f"{GITHUB_AUTH_URL}?{urlencode(params)}"


async def fetch_github_profile(code: str, redirect_uri: str | None = None) -> OAuthProfile:
    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            GITHUB_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.GITHUB_CLIENT_ID,
                "client_secret": settings.GITHUB_CLIENT_SECRET,
                "code": code,
                "redirect_uri": redirect_uri or settings.GITHUB_REDIRECT_URI,
            },
        )
        if token_resp.status_code != 200:
            raise OAuthError("GitHub token exchange failed")
        access_token = token_resp.json().get("access_token")
        if not access_token:
            raise OAuthError("GitHub did not return an access token")

        headers = {
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/vnd.github+json",
        }
        user_resp = await client.get(GITHUB_USER_URL, headers=headers)
        if user_resp.status_code != 200:
            raise OAuthError("Failed to fetch GitHub user profile")
        data = user_resp.json()

        email = data.get("email")
        email_verified = False

        # Always check /user/emails to confirm verification or retrieve a private email.
        emails_resp = await client.get(GITHUB_EMAILS_URL, headers=headers)
        if emails_resp.status_code == 200:
            emails = emails_resp.json()
            primary_verified = next(
                (e for e in emails if e.get("primary") and e.get("verified")),
                None,
            )
            any_verified = next((e for e in emails if e.get("verified")), None)
            chosen = primary_verified or any_verified
            if chosen:
                email = chosen.get("email")
                email_verified = True

    gh_id = data.get("id")
    if gh_id is None:
        raise OAuthError("GitHub profile missing user identifier")

    return OAuthProfile(
        provider="github",
        provider_user_id=str(gh_id),
        email=email,
        email_verified=email_verified,
        full_name=data.get("name") or data.get("login"),
        avatar_url=data.get("avatar_url"),
    )
