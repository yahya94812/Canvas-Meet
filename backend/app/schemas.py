from pydantic import BaseModel, EmailStr


class GoogleAuthCode(BaseModel):
    """Body sent by the frontend after it receives the auth code from Google."""
    code: str


class UserOut(BaseModel):
    name: str
    email: EmailStr
    profile_pic_url: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut