> **Purpose:** Track backend implementation tasks, completed features, technical decisions, and implementation progress.

# 8 — Backend Implementation

## 8.1 Status: complete

All backend features described in `1_requirements.md` are implemented and verified by the E2E test suite (21 scenarios, all passing).

## 8.2 Implemented modules

### `main.py` — application entry
- Creates the FastAPI app, adds CORS middleware, includes all four routers.
- Global `@app.exception_handler(Exception)` returns a JSON 500 with CORS headers so the browser never sees `net::ERR_FAILED`.
- `GET /` health check returns `{ status: "ok", service: "canvas-meet" }`.

### `app/config.py` — settings
- `Settings(BaseSettings)` loads from env / `.env`.
- Defaults are dev-friendly; production values (Redis URL, LiveKit URL/key/secret, JWT secret, Google credentials) are injected via environment variables.

### `app/security.py` — JWT
- `create_access_token(user_id=email)` — 24 h user session.
- `create_invite_token(room_id, admin_email)` — 7-day invite with `type: "invite"`.
- `decode_access_token` / `decode_invite_token` — verify signature + expiry; invite decoder also checks the `type` claim.
- `get_current_user` — HTTPBearer dependency returning the email; protects REST routes.

### `app/db.py` — Redis data layer
- Single lazy async connection pool (`get_redis`).
- All room/user/canvas/message operations as typed async functions (see `4_db_design.md`).
- Messages capped at 500 via `LTRIM` after `RPUSH`.

### `app/schemas.py` — Pydantic models
- `GoogleAuthCode`, `UserOut`, `TokenResponse` (auth)
- `Permissions` (four booleans), `Participant`, `RoomCreate`, `RoomOut`, `JoinRequest` (rooms)
- `ChatMessage` (chat)

### `app/scene_store.py` — in-memory canonical canvas store
- `RoomScene`: per-room `id → element` dict with LWW merge (`should_discard_remote`).
- `hydrate_from_redis` — loads the backup once per room.
- `start_flush_loop` — 2 s debounced background task writes the snapshot to Redis only when dirty.
- `flush_now` — immediate backup (called when a room empties).
- `SceneStore` — process-wide registry; `get(room_id)` / `drop(room_id)`.

### `app/ws_manager.py` — connection manager
- `rooms: dict[room_id, dict[client_id, (email, ws)]]` — keyed by `client_id` for multi-tab support.
- `broadcast` serializes once, sends to all (excluding the originating `client_id`).
- `broadcast_raw` takes a pre-serialized string (hot path).
- `send_to` targets all connections matching an email.
- `asyncio.Lock` guards all mutations; dead sockets are cleaned up after a failed send.

### `app/routes/auth.py`
- `GET /auth/login` — returns the Google consent URL.
- `POST /auth/google` — exchanges the code, fetches userinfo, upserts the user, issues the JWT.
- `GET /auth/me` — returns the current user's profile from Redis.

### `app/routes/rooms.py`
- `POST /rooms` — create a room (admin = caller); returns the invite token.
- `GET /rooms/{room_id}` — room metadata (invite token only if caller is admin).
- `POST /rooms/join-request` — register a pending joiner.
- `GET /rooms/{room_id}/participants` — supplementary REST list.
- `GET /rooms/{room_id}/messages` — supplementary REST list.
- `_make_room_id` — 16-char sha256 of `email:room_name:time` for uniqueness.

### `app/routes/livekit.py`
- `GET /livekit/{room_id}/token` — issues a LiveKit token with `room_join`, `can_publish`, `can_subscribe` grants. Requires the caller to be an approved participant.

### `app/routes/ws.py` — the real-time socket
- Auth via `?token=`, participant lookup, `clientId` + color assignment.
- Initial burst: `INIT`, `participants`, `SCENE_INIT`, chat history, join requests.
- Hot path: `SCENE_UPDATE` (merge + relay via `broadcast_raw`), `MOUSE_LOCATION` (relay). No Redis call.
- Chat: `chat:send` → persist + broadcast `chat:message`.
- Admin: `permissions:set`, `join:approve`, `join:reject`, `kick` — update Redis **and** the live `_conn_state` registry.
- Disconnect: clear `_conn_state`, broadcast `USER_LEFT`, flush scene on empty (but do **not** delete the room).

## 8.3 Key technical decisions

| Decision | Rationale |
|----------|-----------|
| In-memory scene store as source of truth, Redis as debounced backup | A Redis write per keystroke was the original latency killer. Now the hot path is pure memory. |
| `ConnectionManager` keyed by `client_id` (not email) | Lets the same user join from multiple tabs/devices. |
| Shared `_conn_state` registry for live permissions | Admin permission changes take effect immediately without a Redis call per canvas delta or a reconnect. |
| `broadcast_raw` (pre-serialized) on the hot path | Serialize once, send to all — avoids per-recipient JSON encoding. |
| Room not deleted on empty | A brief disconnect/reload should not destroy the room. Only the scene is flushed + the in-memory store dropped. |
| Numeric `ws.readyState === 1` | `WebSocket.OPEN` can be `undefined` in bundled/sandboxed environments; the numeric literal is always safe. |
| Global exception handler returns JSON 500 with CORS | Browsers otherwise report dropped connections as `net::ERR_FAILED`, hiding the real error. |

## 8.4 Known limitations

- **Single process:** the in-memory `SceneStore` and `_conn_state` are process-local. Horizontal scaling would require a shared store (e.g., Redis pub/sub for fan-out).
- **No explicit "end room":** `delete_room` exists but is not wired to any UI; rooms persist until Redis is flushed.
- **No rate limiting** on the WebSocket or REST endpoints.
- **JWT secret default** is `change-me-in-production` — must be overridden in production.

## 8.5 How to run

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# Set env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, JWT_SECRET_KEY, REDIS_URL, LIVEKIT_*
uvicorn main:app --reload --port 8000
```
