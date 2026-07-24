from pydantic import BaseModel, EmailStr, Field


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Permissions
# ---------------------------------------------------------------------------
class Permissions(BaseModel):
    canvas: bool = True
    audio: bool = True
    video: bool = True
    chat: bool = True


# ---------------------------------------------------------------------------
# Rooms
# ---------------------------------------------------------------------------
class RoomCreate(BaseModel):
    room_name: str = Field(min_length=1, max_length=64)


class RoomOut(BaseModel):
    room_id: str
    room_name: str
    admin_email: str
    invite_token: str | None = None  # present only when created by admin


class JoinRequest(BaseModel):
    """A non-admin user requests to join a room."""
    invite_token: str


# ---------------------------------------------------------------------------
# Participants
# ---------------------------------------------------------------------------
class Participant(BaseModel):
    name: str
    email: EmailStr
    profile_pic_url: str | None = None
    permissions: Permissions = Permissions()
    is_admin: bool = False
    approved: bool = False


# ---------------------------------------------------------------------------
# Chat
# ---------------------------------------------------------------------------
class ChatMessage(BaseModel):
    sender: str
    email: str
    content: str
    timestamp: float  # epoch seconds