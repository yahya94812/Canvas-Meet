"""
Live Excalidraw sync backend (prototype - no auth).

Single global room: every connected client receives every other
client's ExcalidrawElement[] the moment they change something.

Run:
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000
"""

import json
import logging
from typing import Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("live-excalidraw")

app = FastAPI(title="Live Excalidraw Backend")

# Prototype only: wide-open CORS since there's no auth layer yet.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    """Tracks connected websockets and broadcasts scene updates."""

    def __init__(self) -> None:
        self.active_connections: Set[WebSocket] = set()
        # Keep the last known scene so brand-new clients can be
        # brought up to date immediately on connect.
        self.last_elements: list = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)
        logger.info("Client connected. Total: %d", len(self.active_connections))

        # Send current scene state to the newly joined client.
        if self.last_elements:
            await websocket.send_text(
                json.dumps({"type": "sync", "elements": self.last_elements})
            )

    def disconnect(self, websocket: WebSocket) -> None:
        self.active_connections.discard(websocket)
        logger.info("Client disconnected. Total: %d", len(self.active_connections))

    async def broadcast(self, message: str, sender: WebSocket) -> None:
        """Send message to every client except the one that sent it."""
        stale: Set[WebSocket] = set()
        for connection in self.active_connections:
            if connection is sender:
                continue
            try:
                await connection.send_text(message)
            except Exception:
                stale.add(connection)

        for conn in stale:
            self.disconnect(conn)


manager = ConnectionManager()


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            raw = await websocket.receive_text()

            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                logger.warning("Received non-JSON payload, ignoring.")
                continue

            # Expected payload shape from client:
            # { "type": "update", "elements": ExcalidrawElement[] }
            if payload.get("type") == "update":
                elements = payload.get("elements", [])
                manager.last_elements = elements

                # Re-broadcast as-is to every other connected client.
                await manager.broadcast(
                    json.dumps({"type": "update", "elements": elements}),
                    sender=websocket,
                )

    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as exc:
        logger.exception("Unexpected websocket error: %s", exc)
        manager.disconnect(websocket)


@app.get("/health")
async def health():
    return {"status": "ok", "clients": len(manager.active_connections)}