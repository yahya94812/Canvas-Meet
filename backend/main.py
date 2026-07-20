"""
Live Excalidraw sync backend (prototype - no auth).

Protocol (mirrors excalidraw-room):
  Client -> Server
    { "type": "SCENE_UPDATE",  "elements": ExcalidrawElement[] }   # only CHANGED elements
    { "type": "MOUSE_LOCATION", "pointer": {x,y}, "button": "up"|"down",
      "selectedElementIds": {...} }

  Server -> Client
    { "type": "INIT", "clientId": str, "color": str }              # sent once, on connect
    { "type": "SCENE_INIT", "elements": ExcalidrawElement[] }       # full snapshot for late joiners
    { "type": "SCENE_UPDATE", "elements": [...], "senderId": str }  # relayed delta
    { "type": "MOUSE_LOCATION", "clientId": str, "color": str,
      "pointer": {...}, "button": ..., "selectedElementIds": {...} }
    { "type": "USER_LEFT", "clientId": str }

The server keeps a canonical element store (id -> element) purely so a
brand-new client can be caught up with SCENE_INIT. It never rewrites or
re-derives deltas -- it just reconciles incoming deltas into its store
(last-write-wins by version/versionNonce) and relays the *original*
delta payload to everyone else untouched.
"""

import json
import logging
import uuid
from itertools import cycle
from typing import Dict, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("live-excalidraw")

app = FastAPI(title="Live Excalidraw Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

CURSOR_COLORS = [
    "#f94144", "#f3722c", "#f9c74f", "#90be6d",
    "#43aa8b", "#577590", "#277da1", "#9b5de5",
]


def should_discard_remote(local: dict, remote: dict) -> bool:
    """True if the remote element is stale and should NOT overwrite local."""
    local_version = local.get("version", 0)
    remote_version = remote.get("version", 0)
    if local_version > remote_version:
        return True
    if local_version == remote_version:
        # Deterministic tie-break so every client (and the server)
        # converges on the same winner: lower versionNonce wins.
        return local.get("versionNonce", 0) < remote.get("versionNonce", 0)
    return False


class Client:
    def __init__(self, ws: WebSocket, client_id: str, color: str):
        self.ws = ws
        self.id = client_id
        self.color = color


class ConnectionManager:
    def __init__(self) -> None:
        self.clients: Dict[WebSocket, Client] = {}
        self.color_cycle = cycle(CURSOR_COLORS)
        # Canonical merged scene, keyed by element id, for late joiners.
        self.scene: Dict[str, dict] = {}

    async def connect(self, websocket: WebSocket) -> Client:
        await websocket.accept()
        client = Client(websocket, str(uuid.uuid4()), next(self.color_cycle))
        self.clients[websocket] = client
        logger.info("Client %s connected. Total: %d", client.id, len(self.clients))

        await websocket.send_text(
            json.dumps({"type": "INIT", "clientId": client.id, "color": client.color})
        )
        if self.scene:
            await websocket.send_text(
                json.dumps({"type": "SCENE_INIT", "elements": list(self.scene.values())})
            )
        return client

    def disconnect(self, websocket: WebSocket) -> Optional[Client]:
        client = self.clients.pop(websocket, None)
        if client:
            logger.info("Client %s disconnected. Total: %d", client.id, len(self.clients))
        return client

    def merge_into_scene(self, elements: list) -> None:
        for el in elements:
            el_id = el.get("id")
            if el_id is None:
                continue
            existing = self.scene.get(el_id)
            if existing is None or not should_discard_remote(existing, el):
                self.scene[el_id] = el

    async def broadcast(self, message: str, sender_ws: WebSocket) -> None:
        stale = []
        for ws in list(self.clients.keys()):
            if ws is sender_ws:
                continue
            try:
                await ws.send_text(message)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(ws)


manager = ConnectionManager()


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    client = await manager.connect(websocket)
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                continue

            msg_type = payload.get("type")

            if msg_type == "SCENE_UPDATE":
                elements = payload.get("elements", [])
                if not elements:
                    continue
                manager.merge_into_scene(elements)
                await manager.broadcast(
                    json.dumps(
                        {"type": "SCENE_UPDATE", "elements": elements, "senderId": client.id}
                    ),
                    sender_ws=websocket,
                )

            elif msg_type == "MOUSE_LOCATION":
                await manager.broadcast(
                    json.dumps(
                        {
                            "type": "MOUSE_LOCATION",
                            "clientId": client.id,
                            "color": client.color,
                            "pointer": payload.get("pointer"),
                            "button": payload.get("button"),
                            "selectedElementIds": payload.get("selectedElementIds"),
                            "username": payload.get("username"),
                        }
                    ),
                    sender_ws=websocket,
                )

    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Unexpected websocket error")
    finally:
        left = manager.disconnect(websocket)
        if left:
            await manager.broadcast(
                json.dumps({"type": "USER_LEFT", "clientId": left.id}), sender_ws=websocket
            )


@app.get("/health")
async def health():
    return {"status": "ok", "clients": len(manager.clients), "elements": len(manager.scene)}