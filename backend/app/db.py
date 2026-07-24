"""
Redis-backed persistence layer for Canvas-Meet.

Each room lives under a unique namespace `room:{room_id}` with the following keys:
    room:{id}:meta            -> hash  { room_name, admin_email }
    room:{id}:users           -> hash  { email -> json(Participant) }
    room:{id}:canvas          -> string (serialized Excalidraw scene)
    room:{id}:messages        -> list  of json(ChatMessage)
    room:{id}:join_requests   -> set   of pending joiner emails

A global set `rooms` tracks all live room ids so we can clean up empty rooms.
"""

import json
import time
from typing import Any

import redis.asyncio as redis

from app.config import settings
from app.schemas import ChatMessage, Participant, Permissions

_pool: redis.Redis | None = None


def get_redis() -> redis.Redis:
    global _pool
    if _pool is None:
        _pool = redis.from_url(settings.REDIS_URL, decode_responses=True)
    return _pool


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _room_key(room_id: str, suffix: str) -> str:
    return f"room:{room_id}:{suffix}"


def _participant_to_dict(p: Participant) -> dict:
    return p.model_dump()


def _participant_from_dict(d: dict) -> Participant:
    return Participant(**d)


# ---------------------------------------------------------------------------
# User upsert (global, for OAuth)
# ---------------------------------------------------------------------------
async def upsert_user(name: str, email: str, profile_pic_url: str | None) -> dict:
    """Store/update a user record. Returns the user dict."""
    r = get_redis()
    user = {"name": name, "email": email, "profile_pic_url": profile_pic_url}
    await r.hset("users", email, json.dumps(user))
    return user


async def get_user_by_email(email: str) -> dict | None:
    r = get_redis()
    raw = await r.hget("users", email)
    return json.loads(raw) if raw else None


# ---------------------------------------------------------------------------
# Room lifecycle
# ---------------------------------------------------------------------------
async def create_room(room_id: str, room_name: str, admin_email: str) -> None:
    r = get_redis()
    async with r.pipeline(transaction=True) as pipe:
        pipe.hset(_room_key(room_id, "meta"), mapping={"room_name": room_name, "admin_email": admin_email})
        pipe.sadd("rooms", room_id)
        await pipe.execute()

    # Admin is the first participant, fully approved with all perms.
    admin = Participant(
        name=admin_email.split("@")[0],
        email=admin_email,
        permissions=Permissions(),
        is_admin=True,
        approved=True,
    )
    await add_participant(room_id, admin)


async def room_exists(room_id: str) -> bool:
    r = get_redis()
    return bool(await r.sismember("rooms", room_id))


async def get_room_meta(room_id: str) -> dict | None:
    r = get_redis()
    meta = await r.hgetall(_room_key(room_id, "meta"))
    if not meta:
        return None
    return {"room_id": room_id, "room_name": meta["room_name"], "admin_email": meta["admin_email"]}


async def delete_room(room_id: str) -> None:
    """Remove a room and all its keys (called when it becomes empty)."""
    r = get_redis()
    keys = await r.keys(f"room:{room_id}:*")
    async with r.pipeline(transaction=True) as pipe:
        for k in keys:
            pipe.delete(k)
        pipe.srem("rooms", room_id)
        await pipe.execute()


# ---------------------------------------------------------------------------
# Participants
# ---------------------------------------------------------------------------
async def add_participant(room_id: str, participant: Participant) -> None:
    r = get_redis()
    await r.hset(_room_key(room_id, "users"), participant.email, json.dumps(_participant_to_dict(participant)))


async def remove_participant(room_id: str, email: str) -> None:
    r = get_redis()
    await r.hdel(_room_key(room_id, "users"), email)


async def get_participant(room_id: str, email: str) -> Participant | None:
    r = get_redis()
    raw = await r.hget(_room_key(room_id, "users"), email)
    return _participant_from_dict(json.loads(raw)) if raw else None


async def get_participants(room_id: str) -> list[Participant]:
    r = get_redis()
    raw = await r.hgetall(_room_key(room_id, "users"))
    return [_participant_from_dict(json.loads(v)) for v in raw.values()]


async def update_permissions(room_id: str, email: str, permissions: Permissions) -> Participant | None:
    p = await get_participant(room_id, email)
    if p is None:
        return None
    p.permissions = permissions
    await add_participant(room_id, p)
    return p


async def approve_participant(room_id: str, email: str) -> Participant | None:
    p = await get_participant(room_id, email)
    if p is None:
        return None
    p.approved = True
    await add_participant(room_id, p)
    return p


# ---------------------------------------------------------------------------
# Join requests (pending approval)
# ---------------------------------------------------------------------------
async def add_join_request(room_id: str, email: str) -> None:
    r = get_redis()
    await r.sadd(_room_key(room_id, "join_requests"), email)


async def remove_join_request(room_id: str, email: str) -> None:
    r = get_redis()
    await r.srem(_room_key(room_id, "join_requests"), email)


async def get_join_requests(room_id: str) -> list[str]:
    r = get_redis()
    return list(await r.smembers(_room_key(room_id, "join_requests")))


# ---------------------------------------------------------------------------
# Canvas state
# ---------------------------------------------------------------------------
async def get_canvas_state(room_id: str) -> str | None:
    r = get_redis()
    return await r.get(_room_key(room_id, "canvas"))


async def set_canvas_state(room_id: str, state: str) -> None:
    r = get_redis()
    await r.set(_room_key(room_id, "canvas"), state)


# ---------------------------------------------------------------------------
# Chat messages
# ---------------------------------------------------------------------------
async def add_message(room_id: str, msg: ChatMessage) -> None:
    r = get_redis()
    await r.rpush(_room_key(room_id, "messages"), json.dumps(msg.model_dump()))
    # Keep last 500 messages to avoid unbounded growth.
    await r.ltrim(_room_key(room_id, "messages"), -500, -1)


async def get_messages(room_id: str) -> list[dict]:
    r = get_redis()
    raw = await r.lrange(_room_key(room_id, "messages"), 0, -1)
    return [json.loads(m) for m in raw]