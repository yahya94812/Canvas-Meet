import hashlib
import time

from fastapi import APIRouter, Depends, HTTPException, status

from app import db
from app.schemas import JoinRequest, Participant, Permissions, RoomCreate, RoomOut
from app.security import create_invite_token, decode_invite_token, get_current_user

router = APIRouter(prefix="/rooms", tags=["rooms"])


def _make_room_id(admin_email: str, room_name: str) -> str:
    """Rooms are uniquely identified by the admin's email (per docs) + a short hash
    so an admin can host multiple rooms with different names."""
    raw = f"{admin_email}:{room_name}:{time.time()}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


@router.post("", response_model=RoomOut)
async def create_room(body: RoomCreate, email: str = Depends(get_current_user)):
    """Admin creates a new live room session."""
    room_id = _make_room_id(email, body.room_name)
    await db.create_room(room_id, body.room_name, email)
    invite_token = create_invite_token(room_id, email)
    return RoomOut(
        room_id=room_id,
        room_name=body.room_name,
        admin_email=email,
        invite_token=invite_token,
    )


@router.get("/{room_id}", response_model=RoomOut)
async def get_room(room_id: str, email: str = Depends(get_current_user)):
    meta = await db.get_room_meta(room_id)
    if meta is None:
        raise HTTPException(status_code=404, detail="Room not found")
    invite_token = None
    if meta["admin_email"] == email:
        invite_token = create_invite_token(room_id, email)
    return RoomOut(
        room_id=room_id,
        room_name=meta["room_name"],
        admin_email=meta["admin_email"],
        invite_token=invite_token,
    )


@router.post("/join-request", response_model=RoomOut)
async def request_join(body: JoinRequest, email: str = Depends(get_current_user)):
    """A non-admin user requests to join a room using an invite token.

    The user is added to the pending join-request set; the admin must approve
    them over the WebSocket before they become a full participant.
    """
    payload = decode_invite_token(body.invite_token)
    room_id = payload["room_id"]

    meta = await db.get_room_meta(room_id)
    if meta is None:
        raise HTTPException(status_code=404, detail="Room not found")

    # If the requester is the admin themselves, they're already a participant.
    if email == meta["admin_email"]:
        return RoomOut(room_id=room_id, room_name=meta["room_name"], admin_email=email)

    # Already approved? Just return the room.
    existing = await db.get_participant(room_id, email)
    if existing and existing.approved:
        return RoomOut(room_id=room_id, room_name=meta["room_name"], admin_email=meta["admin_email"])

    # Otherwise register a pending join request.
    user = await db.get_user_by_email(email)
    pending = Participant(
        name=user["name"] if user else email.split("@")[0],
        email=email,
        profile_pic_url=user.get("profile_pic_url") if user else None,
        permissions=Permissions(),
        is_admin=False,
        approved=False,
    )
    await db.add_participant(room_id, pending)
    await db.add_join_request(room_id, email)

    return RoomOut(room_id=room_id, room_name=meta["room_name"], admin_email=meta["admin_email"])


@router.get("/{room_id}/participants", response_model=list[Participant])
async def list_participants(room_id: str, email: str = Depends(get_current_user)):
    if not await db.room_exists(room_id):
        raise HTTPException(status_code=404, detail="Room not found")
    return await db.get_participants(room_id)


@router.get("/{room_id}/messages")
async def list_messages(room_id: str, email: str = Depends(get_current_user)):
    if not await db.room_exists(room_id):
        raise HTTPException(status_code=404, detail="Room not found")
    return await db.get_messages(room_id)
