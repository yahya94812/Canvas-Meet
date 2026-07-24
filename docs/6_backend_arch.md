> **Purpose:** Design the backend architecture, technology choices, folder structure, services, middleware, caching, logging, and integrations.

# 6 — Backend Architecture

## 6.1 Technology choices

| Concern | Choice | Why |
|---------|--------|-----|
| Web framework | **FastAPI** | Async-native, WebSocket support, Pydantic validation, auto OpenAPI |
| ASGI server | **uvicorn[standard]** | Fast, production-ready ASGI |
| Data store | **Redis (async)** | Fast ephemeral state; hash/list/set fit the room model |
| Auth | **python-jose (JWT)** + Google OAuth | Stateless sessions; invite links are JWTs |
| Real-time | **FastAPI WebSocket** | Single socket per client for canvas/chat/cursors/perms |
| Audio/video | **livekit-api** | Issues LiveKit access tokens |
| HTTP client | **httpx** | Async calls to Google's OAuth endpoints |
| Config | **pydantic-settings** | Typed settings from env / `.env` |

## 6.2 Folder structure

```
backend/
├── main.py                  # FastAPI app, CORS, routers, global exception handler
├── requirements.txt
├── tmp/
│   └── test_sync.py         # E2E WS test (21 scenarios)
└── app/
    ├── __init__.py           # empty package marker
    ├── config.py             # Settings (pydantic-settings)
    ├── db.py                 # Redis data-access layer (all Redis ops)
    ├── schemas.py            # Pydantic models (request/response entities)
    ├── security.py           # JWT create/decode + get_current_user dependency
    ├── scene_store.py        # In-memory canonical canvas store + debounced Redis backup
    ├── ws_manager.py         # ConnectionManager (room → client_id → (email, ws))
    └── routes/
        ├── auth.py           # /auth/* (Google OAuth, /me)
        ├── rooms.py          # /rooms/* (CRUD, join-request)
        ├── livekit.py        # /livekit/* (token issuance)
        └── ws.py             # /ws/{room_id} (the real-time socket)
```

## 6.3 Application bootstrap (`main.py`)

```python
app = FastAPI(title="Canvas-Meet API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, ...)
app.include_router(auth.router)
app.include_router(rooms.router)
app.include_router(livekit.router)
app.include_router(ws.router)

@app.exception_handler(Exception)   # catch-all → JSON 500 with CORS headers
```

## 6.4 Request lifecycle

```mermaid
flowchart LR
    Client -->|HTTP/WS| FastAPI
    FastAPI -->|Bearer| security.get_current_user
    security.get_current_user -->|decode JWT| Redis[db.py]
    FastAPI --> routes/auth.py
    FastAPI --> routes/rooms.py
    FastAPI --> routes/livekit.py
    FastAPI -->|WS| routes/ws.py
    routes/ws.py --> ws_manager
    routes/ws.py --> scene_store
    routes/ws.py --> db.py
    routes/livekit.py --> LiveKit[LiveKit API]
```

## 6.5 The real-time core (`routes/ws.py`)

The WebSocket endpoint is the heart of the backend. It handles:

1. **Auth** — decodes the JWT from `?token=`, looks up the participant in Redis.
2. **Identity** — assigns a `clientId` (UUID) + cursor color per connection.
3. **Initial burst** — sends `INIT`, `participants`, `SCENE_INIT`, chat history, and pending join requests.
4. **Hot path** — `SCENE_UPDATE` and `MOUSE_LOCATION` are relayed using `broadcast_raw` (pre-serialized) with **no Redis round-trip**. Permissions are read from an in-memory `_conn_state` registry.
5. **Admin actions** — `permissions:set`, `join:approve`, `join:reject`, `kick` update Redis **and** the live `_conn_state` so changes take effect immediately.
6. **Disconnect** — removes the connection, clears `_conn_state`, broadcasts `USER_LEFT`, and on the last disconnect flushes the scene to Redis (but does **not** delete the room).

### Live permission enforcement (`_conn_state`)

A process-wide dict keyed by `(room_id, email)` holds `{ perms, approved, is_admin }`. The hot path reads from it; admin handlers update it live. This avoids a Redis call per canvas delta while still enforcing permission changes instantly.

```python
_conn_state: dict[tuple[str, str], dict] = {}
_set_conn_state(room_id, email, perms, approved, is_admin)
_get_conn_state(room_id, email)   # hot path reads here
_clear_conn_state(room_id, email) # on disconnect
```

## 6.6 Connection manager (`ws_manager.py`)

`ConnectionManager` keeps `rooms: dict[room_id, dict[client_id, (email, ws)]]`.

- **Keyed by `client_id`** (not email) so the same user can join from multiple tabs/devices. The `exclude` param of `broadcast`/`broadcast_raw` is a `client_id`, so the originating connection is excluded but the user's *other* tabs still receive updates.
- **`broadcast`** serializes the message once and sends the same string to every recipient.
- **`broadcast_raw`** takes an already-serialized string (used on the hot canvas/cursor path to avoid re-serializing per recipient).
- **`send_to`** finds all connections matching an email (for kick/approve targeting).
- All operations are guarded by an `asyncio.Lock`; dead sockets are cleaned up after a failed send.

## 6.7 Scene store (`scene_store.py`)

`SceneStore` is a process-wide registry of per-room `RoomScene` objects.

- Each `RoomScene` holds `elements: dict[id, element]` — the canonical merged snapshot.
- `merge_into_scene` reconciles incoming deltas with **last-write-wins** (version, then versionNonce).
- `hydrate_from_redis` loads the backup once per room (on first access).
- `start_flush_loop` runs a 2-second debounced background task that writes the snapshot to Redis only when dirty.
- `flush_now` forces an immediate backup (called when a room empties).
- **Design rule:** the in-memory store is the source of truth for new joiners; Redis is only a backup. No Redis write on every keystroke.

## 6.8 Data layer (`db.py`)

All Redis access is centralized in `db.py` as typed async functions (see `4_db_design.md` §4.5). Routes and the WS handler never call Redis directly. A single lazy connection pool (`get_redis()`) is reused.

## 6.9 Security (`security.py`)

- `create_access_token(user_id)` — JWT with `sub = email`, 24 h expiry.
- `create_invite_token(room_id, admin_email)` — JWT with `type: "invite"`, 7-day expiry.
- `decode_access_token` / `decode_invite_token` — verify + decode; `decode_invite_token` also checks the `type` claim.
- `get_current_user` — FastAPI dependency (HTTPBearer) returning the email; used to protect REST routes.

## 6.10 Configuration (`config.py`)

`Settings` (pydantic-settings) loads from environment / `.env`:

| Setting | Default | Notes |
|---------|---------|-------|
| `GOOGLE_CLIENT_ID` / `SECRET` | `""` | OAuth credentials |
| `GOOGLE_REDIRECT_URI` | `http://localhost:5173/auth/callback` | |
| `JWT_SECRET_KEY` | `change-me-in-production` | **Must** be set in prod |
| `JWT_ALGORITHM` | `HS256` | |
| `JWT_EXPIRE_MINUTES` | `1440` (24 h) | User session |
| `JWT_INVITE_EXPIRE_MINUTES` | `10080` (7 d) | Invite links |
| `REDIS_URL` | `redis://localhost:6379/0` | |
| `LIVEKIT_URL` / `API_KEY` / `API_SECRET` | localhost dev defaults | Overridden by env in prod |
| `CORS_ORIGINS` | `[5173, 3000]` | |

## 6.11 Logging

`logging.basicConfig(level=INFO)` in `main.py`. Named loggers: `canvas-meet`, `ws`, `canvas-meet.auth`, `scene-store`. The global exception handler logs full tracebacks before returning a 500.

## 6.12 Integrations

| Integration | Direction | Purpose |
|-------------|-----------|---------|
| Google OAuth | backend → Google | Exchange code, fetch userinfo |
| Redis | backend → Redis | Room/user state + canvas backup |
| LiveKit | backend → LiveKit API | Issue access tokens (the media itself flows client ↔ LiveKit directly) |
