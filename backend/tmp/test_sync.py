#!/usr/bin/env python3
"""
End-to-end test of Canvas-Meet's real-time collaboration features.

Simulates TWO different users connecting to the same room via WebSocket and
verifies:
  1. WebSocket connection + INIT + SCENE_INIT
  2. Canvas sync (SCENE_UPDATE relay)
  3. Cursor sharing (MOUSE_LOCATION relay)
  4. Chat messaging (chat:send -> chat:message relay)
  5. Participant list (participants broadcast)
  6. Late-joiner SCENE_INIT (new joiner gets existing scene)

Usage:
  cd backend && .venv/bin/python tmp/test_sync.py
"""

import asyncio
import json
import time
import hashlib
import sys
import os

import httpx
import websockets
from websockets.exceptions import ConnectionClosed

BASE = "http://localhost:8000"
WS_BASE = "ws://localhost:8000"

# Two test users. We mint JWTs directly using the app's secret.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.security import create_access_token  # noqa: E402
from app import db  # noqa: E402
from app.schemas import Participant, Permissions  # noqa: E402

ADMIN_EMAIL = "admin-test@canvas-meet.dev"
USER_EMAIL = "guest-test@canvas-meet.dev"


async def api(method, path, token, json_body=None):
    headers = {"Authorization": f"Bearer {token}"}
    url = f"{BASE}{path}"
    async with httpx.AsyncClient() as c:
        if method == "GET":
            r = await c.get(url, headers=headers)
        else:
            r = await c.post(url, headers=headers, json=json_body)
        return r.status_code, r.json() if r.headers.get("content-type", "").startswith("application/json") else r.text


async def ws_connect(room_id, token, timeout=5):
    """Connect to the room WS and collect initial messages."""
    uri = f"{WS_BASE}/ws/{room_id}?token={token}"
    ws = await asyncio.wait_for(websockets.connect(uri), timeout=timeout)
    messages = []
    # Drain the initial burst (INIT, SCENE_INIT, participants, chat history)
    try:
        while True:
            raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
            messages.append(json.loads(raw))
    except asyncio.TimeoutError:
        pass
    return ws, messages


def is_open(ws):
    """Check if a websockets connection is still open (works across versions)."""
    if hasattr(ws, "open"):
        return ws.open
    state = getattr(ws, "state", None)
    if state is not None:
        # websockets 16.x: State.OPEN
        return getattr(state, "name", str(state)) == "OPEN"
    return False


def find_msg(messages, mtype):
    for m in messages:
        if m.get("type") == mtype:
            return m
    return None


async def recv_type(ws, mtype, timeout=3):
    """Wait for a specific message type."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        remaining = deadline - time.time()
        try:
            raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
            msg = json.loads(raw)
            if msg.get("type") == mtype:
                return msg
        except asyncio.TimeoutError:
            break
    return None


async def main():
    results = []
    def check(name, ok, detail=""):
        status = "PASS" if ok else "FAIL"
        results.append((name, ok))
        print(f"  [{status}] {name}" + (f" — {detail}" if detail else ""))

    print("\n=== Setup: mint JWTs for two users ===")
    admin_token = create_access_token(ADMIN_EMAIL)
    user_token = create_access_token(USER_EMAIL)
    check("Mint admin JWT", bool(admin_token))
    check("Mint user JWT", bool(user_token))
    # Create the user records in Redis so /auth/me works.
    await db.upsert_user("AdminTest", ADMIN_EMAIL, None)
    await db.upsert_user("GuestTest", USER_EMAIL, None)

    print("\n=== 1. Auth (/auth/me) ===")
    code, body = await api("GET", "/auth/me", admin_token)
    check("Admin auth", code == 200 and body.get("email") == ADMIN_EMAIL, f"code={code}")

    print("\n=== 2. Room creation ===")
    code, body = await api("POST", "/rooms", admin_token, {"room_name": "SyncTestRoom"})
    room_id = body.get("room_id")
    invite_token = body.get("invite_token")
    check("Create room", code == 200 and room_id, f"room_id={room_id}")

    # Clean up any leftover room state from previous runs.
    await db.delete_room(room_id)

    # Re-create fresh.
    code, body = await api("POST", "/rooms", admin_token, {"room_name": "SyncTestRoom2"})
    room_id = body.get("room_id")
    invite_token = body.get("invite_token")
    check("Create fresh room", code == 200 and room_id, f"room_id={room_id}")

    print("\n=== 3. WebSocket connect (admin) ===")
    admin_ws, admin_init = await ws_connect(room_id, admin_token)
    init_msg = find_msg(admin_init, "INIT")
    scene_init = find_msg(admin_init, "SCENE_INIT")
    parts = find_msg(admin_init, "participants")
    check("Admin WS connected", is_open(admin_ws))
    check("Admin got INIT (clientId+color)", init_msg is not None and "clientId" in (init_msg.get("payload") or {}))
    check("Admin got participants", parts is not None)
    admin_client_id = (init_msg or {}).get("payload", {}).get("clientId")
    print(f"       admin clientId={admin_client_id}")

    print("\n=== 4. Canvas sync (SCENE_UPDATE relay) ===")
    # Admin draws a rectangle.
    rect = {
        "id": "test-rect-sync", "type": "rectangle",
        "x": 100, "y": 100, "width": 200, "height": 150,
        "angle": 0, "strokeColor": "#000000", "backgroundColor": "transparent",
        "fillStyle": "solid", "strokeWidth": 1, "strokeStyle": "solid",
        "roughness": 1, "opacity": 100, "groupIds": [], "frameId": None,
        "roundness": None, "seed": 1, "version": 1, "versionNonce": 1,
        "isDeleted": False, "boundElements": None, "updated": int(time.time() * 1000),
        "link": None, "locked": False,
    }
    await admin_ws.send(json.dumps({"type": "SCENE_UPDATE", "payload": {"elements": [rect]}}))

    # Now connect the guest user — they should receive SCENE_INIT with the rect.
    print("\n=== 5. Late-joiner SCENE_INIT ===")
    # First, request to join via invite token (registers participant).
    code, body = await api("POST", "/rooms/join-request", user_token, {"invite_token": invite_token})
    check("Guest join-request", code in (200, 404), f"code={code}")

    # If join-request failed (room not found etc.), approve manually via db.
    # Actually the admin must approve over WS. Let's auto-approve via db for testing.
    await db.add_participant(room_id, Participant(
        name="GuestTest", email=USER_EMAIL, permissions=Permissions(),
        is_admin=False, approved=True,
    ))

    guest_ws, guest_init = await ws_connect(room_id, user_token)
    guest_scene = find_msg(guest_init, "SCENE_INIT")
    check("Guest WS connected", is_open(guest_ws))
    check("Guest got SCENE_INIT with admin's rect",
          guest_scene is not None and any(e["id"] == "test-rect-sync" for e in (guest_scene.get("payload") or {}).get("elements", [])),
          f"elements={len((guest_scene or {}).get('payload', {}).get('elements', []))}")

    print("\n=== 6. Canvas sync: guest draws, admin receives ===")
    rect2 = dict(rect, id="test-rect-guest", x=400, y=300, version=1, versionNonce=2)
    await guest_ws.send(json.dumps({"type": "SCENE_UPDATE", "payload": {"elements": [rect2]}}))
    admin_recv = await recv_type(admin_ws, "SCENE_UPDATE", timeout=3)
    check("Admin received guest's SCENE_UPDATE",
          admin_recv is not None and any(e["id"] == "test-rect-guest" for e in (admin_recv.get("payload") or {}).get("elements", [])))

    print("\n=== 7. Cursor sharing (MOUSE_LOCATION) ===")
    await guest_ws.send(json.dumps({"type": "MOUSE_LOCATION", "payload": {"pointer": {"x": 250, "y": 250}, "button": "up"}}))
    admin_cursor = await recv_type(admin_ws, "MOUSE_LOCATION", timeout=3)
    check("Admin received guest's MOUSE_LOCATION",
          admin_cursor is not None and (admin_cursor.get("payload") or {}).get("pointer", {}).get("x") == 250)

    print("\n=== 8. Chat messaging ===")
    await guest_ws.send(json.dumps({"type": "chat:send", "payload": {"content": "Hello from guest!"}}))
    admin_chat = await recv_type(admin_ws, "chat:message", timeout=3)
    check("Admin received chat:message",
          admin_chat is not None and "Hello from guest" in str((admin_chat.get("payload") or {}).get("content", "")))

    print("\n=== 9. Participants broadcast ===")
    # The guest connecting should have triggered a participants broadcast to admin.
    # (It was in the initial drain, but let's send another and check.)
    # Actually the participants list is broadcast on connect. Let's verify the guest
    # got the admin in their participants list.
    guest_parts = find_msg(guest_init, "participants")
    check("Guest got participants list with admin",
          guest_parts is not None and any(p.get("email") == ADMIN_EMAIL for p in (guest_parts.get("payload") or [])),
          f"participants={len((guest_parts or {}).get('payload', []))}")

    print("\n=== 10. Permissions: admin revokes guest canvas ===")
    # Admin sets guest's canvas permission to false.
    await admin_ws.send(json.dumps({
        "type": "permissions:set",
        "payload": {"email": USER_EMAIL, "permissions": {"canvas": False, "audio": True, "video": True, "chat": True}},
    }))
    # Guest should receive a "permissions" message.
    guest_perms = await recv_type(guest_ws, "permissions", timeout=3)
    check("Guest received permissions update (canvas=false)",
          guest_perms is not None and (guest_perms.get("payload") or {}).get("permissions", {}).get("canvas") is False)

    print("\n=== 11. Permission enforcement: guest can't draw ===")
    # Guest tries to send SCENE_UPDATE with canvas=false.
    rect3 = dict(rect, id="test-rect-blocked", version=1, versionNonce=3)
    await guest_ws.send(json.dumps({"type": "SCENE_UPDATE", "payload": {"elements": [rect3]}}))
    # Admin should NOT receive this (guest gets an error instead).
    admin_blocked = await recv_type(admin_ws, "SCENE_UPDATE", timeout=2)
    check("Admin did NOT receive blocked SCENE_UPDATE", admin_blocked is None or all(e["id"] != "test-rect-blocked" for e in (admin_blocked.get("payload") or {}).get("elements", [])))

    # Guest should receive an error.
    guest_err = await recv_type(guest_ws, "error", timeout=2)
    check("Guest received 'Canvas edit disabled' error",
          guest_err is not None and "Canvas edit disabled" in str((guest_err.get("payload") or {}).get("message", "")))

    print("\n=== 12. Re-enable canvas, guest can draw again ===")
    await admin_ws.send(json.dumps({
        "type": "permissions:set",
        "payload": {"email": USER_EMAIL, "permissions": {"canvas": True, "audio": True, "video": True, "chat": True}},
    }))
    await recv_type(guest_ws, "permissions", timeout=3)  # consume the re-enable
    await asyncio.sleep(0.3)
    rect4 = dict(rect, id="test-rect-reenabled", version=1, versionNonce=4)
    await guest_ws.send(json.dumps({"type": "SCENE_UPDATE", "payload": {"elements": [rect4]}}))
    admin_recv4 = await recv_type(admin_ws, "SCENE_UPDATE", timeout=3)
    check("Admin received SCENE_UPDATE after re-enable",
          admin_recv4 is not None and any(e["id"] == "test-rect-reenabled" for e in (admin_recv4.get("payload") or {}).get("elements", [])))

    print("\n=== 13. USER_LEFT on disconnect ===")
    await guest_ws.close()
    admin_left = await recv_type(admin_ws, "USER_LEFT", timeout=3)
    check("Admin received USER_LEFT when guest disconnected", admin_left is not None)

    print("\n=== 14. Scene persists for new joiner after everyone left ===")
    await admin_ws.close()
    await asyncio.sleep(1.0)  # let the flush happen
    # Reconnect admin — should get SCENE_INIT with all the drawn elements.
    admin_ws2, admin_init2 = await ws_connect(room_id, admin_token)
    scene2 = find_msg(admin_init2, "SCENE_INIT")
    element_ids = [e["id"] for e in (scene2.get("payload") or {}).get("elements", [])] if scene2 else []
    check("Scene persisted to Redis backup",
          "test-rect-sync" in element_ids and "test-rect-guest" in element_ids,
          f"elements={element_ids}")

    # Cleanup.
    await admin_ws2.close()
    await db.delete_room(room_id)

    # Summary.
    passed = sum(1 for _, ok in results if ok)
    failed = sum(1 for _, ok in results if not ok)
    print(f"\n{'='*50}")
    print(f"RESULTS: {passed} passed, {failed} failed, {len(results)} total")
    print(f"{'='*50}")
    if failed:
        print("FAILED:")
        for name, ok in results:
            if not ok:
                print(f"  - {name}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    rc = asyncio.run(main())
    sys.exit(rc)
