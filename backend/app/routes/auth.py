from urllib.parse import urlencode
import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException, status

from app.config import settings
from app.db import upsert_user
from app.schemas import GoogleAuthCode, TokenResponse, UserOut
from app.security import create_access_token, get_current_user

logger = logging.getLogger("canvas-meet.auth")

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/login")
def google_login():
    """
    Step 1: Frontend calls this (or builds the URL itself) to know where to
    send the user for Google's consent screen.
    """
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "consent",
    }
    url = f"{settings.GOOGLE_AUTH_URL}?{urlencode(params)}"
    return {"auth_url": url}


@router.post("/google", response_model=TokenResponse)
async def google_auth(payload: GoogleAuthCode):
    """
    Step 2 onward:
      Frontend -> Backend (auth code)                [payload.code]
      Backend -> Google Auth Server (code + secret)   [exchange for access token]
      Backend -> Google API (access token)            [fetch user info]
      Backend -> Database (user data)                 [upsert_user - placeholder]
      Backend -> Frontend (JWT)
    """
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            # Backend -> Google Auth Server: exchange auth code for access token
            token_resp = await client.post(
                settings.GOOGLE_TOKEN_URL,
                data={
                    "code": payload.code,
                    "client_id": settings.GOOGLE_CLIENT_ID,
                    "client_secret": settings.GOOGLE_CLIENT_SECRET,
                    "redirect_uri": settings.GOOGLE_REDIRECT_URI,
                    "grant_type": "authorization_code",
                },
            )

            if token_resp.status_code != 200:
                logger.warning("Google token exchange failed: %s", token_resp.text)
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Failed to exchange auth code: {token_resp.text}",
                )

            token_data = token_resp.json()
            google_access_token = token_data.get("access_token")

            if not google_access_token:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No access token returned by Google",
                )

            # Backend -> Google API: fetch user profile using the access token
            userinfo_resp = await client.get(
                settings.GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {google_access_token}"},
            )

            if userinfo_resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Failed to fetch user info from Google",
                )

            google_user = userinfo_resp.json()
        except HTTPException:
            raise
        except httpx.HTTPError as e:
            logger.exception("Network error talking to Google")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Network error contacting Google: {e}",
            )

    name = google_user.get("name")
    email = google_user.get("email")
    profile_pic_url = google_user.get("picture")

    if not email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Google account has no email")

    # Backend -> Database: store/update user (Redis-backed)
    try:
        user = await upsert_user(name=name, email=email, profile_pic_url=profile_pic_url)
    except Exception as e:
        logger.exception("Redis upsert failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Failed to store user: {e}",
        )

    # Issue JWT with user's email as the subject/user_id
    access_token = create_access_token(user_id=email)

    return TokenResponse(access_token=access_token, user=UserOut(**user))


@router.get("/me", response_model=UserOut)
async def get_me(current_user_email: str = Depends(get_current_user)):
    """Return the current authenticated user's profile from Redis."""
    from app.db import get_user_by_email

    user = await get_user_by_email(current_user_email)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return UserOut(**user)