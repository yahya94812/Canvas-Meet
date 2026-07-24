"""In-memory canonical scene store for a room's Excalidraw elements.

The store keeps a merged snapshot of every element (id -> element) purely so
a brand-new client can be caught up with SCENE_INIT. It never rewrites or
re-derives deltas — it just reconciles incoming deltas into its store
(last-write-wins by version/versionNonce) and relays the *original* delta
to everyone else untouched.

Redis is used only as a backup so the scene survives a server restart.
The store is hydrated from Redis on first access for a room and flushed to
Redis on a debounce so we don't write on every keystroke.
"""

import asyncio
import json
import logging
from typing import Any

logger = logging.getLogger("scene-store")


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


class RoomScene:
    """Per-room canonical element store with a debounced Redis backup."""

    def __init__(self, room_id: str, flush_interval_s: float = 2.0) -> None:
        self.room_id = room_id
        # id -> element dict
        self.elements: dict[str, dict[str, Any]] = {}
        self._hydrated = False
        self._dirty = False
        self._flush_task: asyncio.Task | None = None
        self._flush_interval_s = flush_interval_s
        self._lock = asyncio.Lock()

    def merge_into_scene(self, elements: list[dict]) -> None:
        """Reconcile an incoming delta into the store (last-write-wins)."""
        for el in elements:
            el_id = el.get("id")
            if el_id is None:
                continue
            existing = self.elements.get(el_id)
            if existing is None or not should_discard_remote(existing, el):
                self.elements[el_id] = el

    def snapshot(self) -> list[dict]:
        """Full element list for late joiners (SCENE_INIT)."""
        return list(self.elements.values())

    def mark_dirty(self) -> None:
        self._dirty = True

    async def hydrate_from_redis(self, redis_get) -> None:
        """Load the backup from Redis once, on first access for this room."""
        async with self._lock:
            if self._hydrated:
                return
            self._hydrated = True
            try:
                raw = await redis_get(self.room_id)
                if raw:
                    data = json.loads(raw)
                    elements = data.get("elements", []) if isinstance(data, dict) else data
                    for el in elements:
                        el_id = el.get("id")
                        if el_id is not None:
                            self.elements[el_id] = el
                    logger.info("Hydrated scene for room %s (%d elements)", self.room_id, len(self.elements))
            except Exception:
                logger.exception("Failed to hydrate scene for room %s", self.room_id)

    def start_flush_loop(self, redis_set) -> None:
        """Begin a debounced background loop that backs the store up to Redis."""
        if self._flush_task is not None and not self._flush_task.done():
            return

        async def _loop():
            while True:
                await asyncio.sleep(self._flush_interval_s)
                if not self._dirty:
                    continue
                self._dirty = False
                try:
                    await redis_set(self.room_id, json.dumps({"elements": self.snapshot()}))
                except Exception:
                    logger.exception("Redis backup failed for room %s", self.room_id)

        self._flush_task = asyncio.create_task(_loop())

    async def flush_now(self, redis_set) -> None:
        """Force an immediate backup (e.g. when the room empties)."""
        self._dirty = False
        if self._flush_task is not None:
            self._flush_task.cancel()
            self._flush_task = None
        try:
            await redis_set(self.room_id, json.dumps({"elements": self.snapshot()}))
        except Exception:
            logger.exception("Final flush failed for room %s", self.room_id)

    def stop(self) -> None:
        if self._flush_task is not None:
            self._flush_task.cancel()
            self._flush_task = None


class SceneStore:
    """Process-wide registry of per-room canonical scenes."""

    def __init__(self) -> None:
        self._rooms: dict[str, RoomScene] = {}
        self._lock = asyncio.Lock()

    async def get(self, room_id: str) -> RoomScene:
        async with self._lock:
            scene = self._rooms.get(room_id)
            if scene is None:
                scene = RoomScene(room_id)
                self._rooms[room_id] = scene
            return scene

    async def drop(self, room_id: str) -> None:
        async with self._lock:
            scene = self._rooms.pop(room_id, None)
        if scene is not None:
            scene.stop()


# Singleton used by the WS endpoint.
scene_store = SceneStore()
