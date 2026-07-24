"""WebSocket endpoint for a room.

Canvas sync protocol (mirrors excalidraw-room — fast, low-bandwidth):

  Client -> Server
    { "type": "SCENE_UPDATE",   "payload": { "elements": [...] } }   # only CHANGED elements
    { "type": "MOUSE_LOCATION", "payload": { "pointer": {x,y}, "button": "up"|"down" } }
    { "type": "chat:send",        "payload": { "content": "..." } }
    { "type": "permissions:set", "payload": { "email": "...", "permissions": {...} } }   (admin only)
    { "type": "join:approve",     "payload": { "email": "..." } }                        (admin only)
    { "type": "join:reject",      "payload": { "email": "..." } }                        (admin only)
    { "type": "kick",             "payload": { "email": "..." } }                        (admin only)

  Server -> Client
    { "type": "INIT",          "payload": { "clientId": "...", "color": "..." } }   # once, on connect
    { "type": "SCENE_INIT",     "payload": { "elements": [...] } }                    # full snapshot for late joiners
    { "type": "SCENE_UPDATE",   "payload": { "elements": [...], "by": "email" } }     # relayed delta
    { "type": "MOUSE_LOCATION", "payload": { "clientId": "...", "color": "...", "pointer": {...}, "by": "email" } }
    { "type": "USER_LEFT",      "payload": { "clientId": "..." } }
    { "type": "participants",   "payload": [ Participant, ... ] }
    { "type": "chat:message",    "payload": ChatMessage }
    { "type": "permissions",     "payload": { "email": "...", "permissions": {...} } }
    { "type": "join:request",     "payload": { "email": "..." } }
    { "type": "join:pending",    "payload": { "email": "..." } }
    { "type": "join:approved",    "payload": { "email": "..." } }
    { "type": "join:rejected",    "payload": { "email": "..." } }
    { "type": "kicked",          "payload": { "email": "..." } }
    { "type": "error",           "payload": { "message": "..." } }

The server keeps an in-memory canonical element store (id -> element) so a
brand-new client can be caught up with SCENE_INIT. It never rewrites deltas —
it reconciles incoming deltas into its store (last-write-wins by
version/versionNonce) and relays the *original* delta to everyone else
untouched. Redis is only a backup (debounced) so the scene survives a
server restart; it is NOT written on every keystroke.
"""

import json
import logging
import time
import uuid
from itertools import cycle

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app import db
from app.schemas import ChatMessage, Permissions
from app.scene_store import scene_store
from app.security import decode_access_token
from app.ws_manager import manager

router = APIRouter(tags=["ws"])

logger = logging.getLogger("ws")

# Shared, mutable per-connection permission state. Keyed by (room_id, email)
# -> dict with "perms" (Permissions), "approved" (bool), "is_admin" (bool).
# The hot path reads from here (no Redis round-trip); the admin handler
# updates here when permissions change so enforcement is immediate.
_conn_state: dict[tuple[str, str], dict] = {}


def _set_conn_state(room_id: str, email: str, perms: Permissions, approved: bool, is_admin: bool) -> None:
    _conn_state[(room_id, email)] = {"perms": perms, "approved": approved, "is_admin": is_admin}


def _get_conn_state(room_id: str, email: str) -> dict | None:
    return _conn_state.get((room_id, email))


def _clear_conn_state(room_id: str, email: str) -> None:
    _conn_state.pop((room_id, email), None)

CURSOR_COLORS = [
    "#f94144", "#f3722c", "#f9c74f", "#90be6d",
    "#43aa8b", "#577590", "#277da1", "#9b5de5",
]
_color_cycle = cycle(CURSOR_COLORS)


async def _broadcast_participants(room_id: str) -> None:
    participants = [p.model_dump() for p in await db.get_participants(room_id)]
    await manager.broadcast(room_id, {"type": "participants", "payload": participants})


async def _broadcast_join_requests(room_id: str) -> None:
    reqs = await db.get_join_requests(room_id)
    for email in reqs:
        await manager.broadcast(room_id, {"type": "join:request", "payload": {"email": email}})


@router.websocket("/ws/{room_id}")
async def room_ws(ws: WebSocket, room_id: str):
    # Authenticate via query param ?token=<jwt>
    token = ws.query_params.get("token")
    if not token:
        await ws.close(code=4401)
        return
    try:
        payload = decode_access_token(token)
    except Exception:
        await ws.close(code=4401)
        return
    email = payload.get("sub")
    if not email:
        await ws.close(code=4401)
        return

    if not await db.room_exists(room_id):
        await ws.close(code=4404)
        return

    participant = await db.get_participant(room_id, email)
    if participant is None:
        await ws.close(code=4403)
        return

    # Assign a stable client id + cursor color for this connection.
    client_id = str(uuid.uuid4())
    color = next(_color_cycle)

    await manager.connect(room_id, client_id, email, ws)
    try:
        # If the user is not yet approved, tell them to wait.
        if not participant.approved:
            await ws.send_text(json.dumps({"type": "join:pending", "payload": {"email": email}}))

        # Send the connection identity (clientId + color) once.
        await ws.send_text(json.dumps({"type": "INIT", "payload": {"clientId": client_id, "color": color}}))

        # Send initial state to the newly connected client.
        participants = [p.model_dump() for p in await db.get_participants(room_id)]
        await ws.send_text(json.dumps({"type": "participants", "payload": participants}))

        # Hydrate the in-memory scene from the Redis backup (once per room)
        # and send the full snapshot to the late joiner.
        scene = await scene_store.get(room_id)
        await scene.hydrate_from_redis(db.get_canvas_state)
        scene.start_flush_loop(db.set_canvas_state)
        snapshot = scene.snapshot()
        if snapshot:
            await ws.send_text(json.dumps({"type": "SCENE_INIT", "payload": {"elements": snapshot}}))

        messages = await db.get_messages(room_id)
        for m in messages:
            await ws.send_text(json.dumps({"type": "chat:message", "payload": m}))

        await _broadcast_join_requests(room_id)

        # Notify others that the participant list may have changed.
        await _broadcast_participants(room_id)

        # Cache the participant in memory for the hot path. We refresh it only
        # when a permission-sensitive message arrives (admin actions, or a
        # "permissions" broadcast targeting this user), NOT on every canvas
        # delta — a Redis round-trip per stroke was the main latency killer.
        participant = await db.get_participant(room_id, email)
        if participant is None:
            await ws.close(code=4403)
            return
        # Store in the shared registry so the admin handler can update our
        # permissions live (e.g. revoke canvas) without a reconnect.
        _set_conn_state(room_id, email, participant.permissions, participant.approved, participant.is_admin)
        perms_cache = participant.permissions
        approved_cache = participant.approved
        is_admin_cache = participant.is_admin

        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue

            mtype = msg.get("type")
            payload = msg.get("payload", {})

            # The hot path (canvas + cursors) uses the cached permissions only.
            # No Redis call here — this is what makes drawing feel real-time.
            # We read from the shared registry so live permission updates
            # (permissions:set) take effect immediately.
            st = _get_conn_state(room_id, email)
            perms_now = st["perms"] if st else perms_cache

            # ---- Canvas: relay deltas to others + merge into the store ----
            if mtype == "SCENE_UPDATE":
                if not perms_now.canvas:
                    await ws.send_text(json.dumps({"type": "error", "payload": {"message": "Canvas edit disabled"}}))
                    continue
                elements = payload.get("elements", [])
                if not elements:
                    continue
                # Merge into the canonical store (last-write-wins) and mark
                # the debounced Redis backup as dirty. No Redis write here.
                scene.merge_into_scene(elements)
                scene.mark_dirty()
                # Relay the *original* delta to everyone else untouched.
                # Pre-serialize once and send raw bytes to every recipient.
                relay = json.dumps(
                    {"type": "SCENE_UPDATE", "payload": {"elements": elements, "by": email}}
                )
                await manager.broadcast_raw(room_id, relay, exclude=client_id)

            # ---- Live cursors: relay to others, never touch the scene ----
            elif mtype == "MOUSE_LOCATION":
                relay = json.dumps(
                    {
                        "type": "MOUSE_LOCATION",
                        "payload": {
                            "clientId": client_id,
                            "color": color,
                            "pointer": payload.get("pointer"),
                            "button": payload.get("button"),
                            "by": email,
                            "username": participant.name,
                        },
                    }
                )
                await manager.broadcast_raw(room_id, relay, exclude=client_id)

            # ---- Chat ----
            elif mtype == "chat:send":
                if not perms_now.chat:
                    await ws.send_text(json.dumps({"type": "error", "payload": {"message": "Chat disabled"}}))
                    continue
                content = (payload.get("content") or "").strip()
                if not content:
                    continue
                chat = ChatMessage(
                    sender=participant.name,
                    email=email,
                    content=content,
                    timestamp=time.time(),
                )
                await db.add_message(room_id, chat)
                await manager.broadcast(room_id, {"type": "chat:message", "payload": chat.model_dump()})

            # ---- Admin actions (refresh cache after these) ----
            elif mtype in ("permissions:set", "join:approve", "join:reject", "kick"):
                if not is_admin_cache:
                    await ws.send_text(json.dumps({"type": "error", "payload": {"message": "Admin only"}}))
                    continue

                if mtype == "permissions:set":
                    target_email = payload.get("email")
                    perms_data = payload.get("permissions", {})
                    perms = Permissions(**perms_data)
                    updated = await db.update_permissions(room_id, target_email, perms)
                    if updated:
                        # Update the target's live in-memory cache so the hot
                        # path enforces the new permissions immediately (no
                        # reconnect needed).
                        st = _get_conn_state(room_id, target_email)
                        if st is not None:
                            st["perms"] = perms
                        await manager.broadcast(
                            room_id,
                            {"type": "permissions", "payload": {"email": target_email, "permissions": perms.model_dump()}},
                        )

                elif mtype == "join:approve":
                    target_email = payload.get("email")
                    approved = await db.approve_participant(room_id, target_email)
                    await db.remove_join_request(room_id, target_email)
                    if approved:
                        # Update the target's live cache so they're treated as
                        # approved without reconnecting.
                        st = _get_conn_state(room_id, target_email)
                        if st is not None:
                            st["approved"] = True
                        await manager.send_to(room_id, target_email, {"type": "join:approved", "payload": {"email": target_email}})
                        await manager.broadcast(room_id, {"type": "join:approved", "payload": {"email": target_email}})
                        await _broadcast_participants(room_id)

                elif mtype == "join:reject":
                    target_email = payload.get("email")
                    await db.remove_join_request(room_id, target_email)
                    await db.remove_participant(room_id, target_email)
                    await manager.broadcast(room_id, {"type": "join:rejected", "payload": {"email": target_email}})
                    await _broadcast_participants(room_id)

                elif mtype == "kick":
                    target_email = payload.get("email")
                    await db.remove_participant(room_id, target_email)
                    await manager.send_to(room_id, target_email, {"type": "kicked", "payload": {"email": target_email}})
                    await _broadcast_participants(room_id)

            else:
                await ws.send_text(json.dumps({"type": "error", "payload": {"message": f"Unknown type {mtype}"}}))

    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(room_id, client_id)
        _clear_conn_state(room_id, email)
        # Tell others this cursor is gone.
        await manager.broadcast(room_id, {"type": "USER_LEFT", "payload": {"clientId": client_id}}, exclude=client_id)
        size = await manager.room_size(room_id)
        if size == 0:
            # Everyone left: flush the scene to Redis as a final backup so a
            # returning user (e.g. admin reloading) still gets SCENE_INIT.
            # We do NOT delete the room here — a brief disconnect/reload
            # should not destroy the room. The room stays in Redis until the
            # admin explicitly ends it (or it expires).
            scene = await scene_store.get(room_id)
            await scene.flush_now(db.set_canvas_state)
            await scene_store.drop(room_id)
        else:
            await _broadcast_participants(room_id)
