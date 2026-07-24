"""LiveKit token issuance for audio/video in a room."""

from fastapi import APIRouter, Depends, HTTPException

from app import db
from app.config import settings
from app.security import get_current_user

router = APIRouter(prefix="/livekit", tags=["livekit"])


@router.get("/{room_id}/token")
async def get_livekit_token(room_id: str, email: str = Depends(get_current_user)):
    """Issue a LiveKit access token for the current user to join the room's
    audio/video track.

    Requires the user to be an approved participant of the room.
    """
    if not await db.room_exists(room_id):
        raise HTTPException(status_code=404, detail="Room not found")

    participant = await db.get_participant(room_id, email)
    if participant is None or not participant.approved:
        raise HTTPException(status_code=403, detail="Not an approved participant")

    try:
        # livekit-api package
        from livekit import api as lk_api

        identity = email.replace("@", "_at_")
        token = (
            lk_api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
            .with_identity(identity)
            .with_name(participant.name)
            .with_grants(lk_api.VideoGrants(room_join=True, room=room_id, can_publish=True, can_subscribe=True))
            .to_jwt()
        )
    except Exception as e:
        # Fallback: if livekit-api isn't installed/configured, return a clear error.
        raise HTTPException(status_code=500, detail=f"LiveKit token generation failed: {e}")

    return {"token": token, "url": settings.LIVEKIT_URL, "permissions": participant.permissions.model_dump()}
