"""
In-memory connection manager for room WebSockets.

Keeps a map of room_id -> { client_id -> (email, WebSocket) } so the server can
broadcast canvas updates, chat messages, participant changes, and permission
changes to every connected client in a room. Keying by client_id (unique per
connection) instead of email allows the same user to be joined from multiple
tabs/devices simultaneously.
"""

import asyncio
import json
from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self) -> None:
        # room_id -> { client_id: (email, WebSocket) }
        self.rooms: dict[str, dict[str, tuple[str, WebSocket]]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, room_id: str, client_id: str, email: str, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self.rooms.setdefault(room_id, {})[client_id] = (email, ws)

    async def disconnect(self, room_id: str, client_id: str) -> None:
        async with self._lock:
            room = self.rooms.get(room_id)
            if room and client_id in room:
                room.pop(client_id, None)
                if not room:
                    self.rooms.pop(room_id, None)

    async def room_size(self, room_id: str) -> int:
        async with self._lock:
            return len(self.rooms.get(room_id, {}))

    async def broadcast(self, room_id: str, message: dict[str, Any], exclude: str | None = None) -> None:
        # Serialize ONCE, then send the same string to every recipient.
        # `exclude` is a client_id (the originating connection) so the same
        # user's other tabs/devices still receive the broadcast.
        raw = json.dumps(message)
        async with self._lock:
            room = self.rooms.get(room_id, {})
            targets = [(cid, ws) for cid, (email, ws) in room.items() if cid != exclude]
        dead: list[str] = []
        for cid, ws in targets:
            try:
                await ws.send_text(raw)
            except Exception:
                dead.append(cid)
        # Clean up any sockets that failed to send.
        for cid in dead:
            await self.disconnect(room_id, cid)

    async def broadcast_raw(self, room_id: str, raw: str, exclude: str | None = None) -> None:
        """Broadcast an already-serialized string. Avoids re-serializing the
        same message for every recipient on the hot canvas/cursor path.
        `exclude` is a client_id (the originating connection)."""
        async with self._lock:
            room = self.rooms.get(room_id, {})
            targets = [(cid, ws) for cid, (email, ws) in room.items() if cid != exclude]
        dead: list[str] = []
        for cid, ws in targets:
            try:
                await ws.send_text(raw)
            except Exception:
                dead.append(cid)
        for cid in dead:
            await self.disconnect(room_id, cid)

    async def send_to(self, room_id: str, email: str, message: dict[str, Any]) -> None:
        async with self._lock:
            room = self.rooms.get(room_id, {})
            targets = [(cid, ws) for cid, (e, ws) in room.items() if e == email]
        dead: list[str] = []
        for cid, ws in targets:
            try:
                await ws.send_text(json.dumps(message))
            except Exception:
                dead.append(cid)
        for cid in dead:
            await self.disconnect(room_id, cid)


manager = ConnectionManager()
