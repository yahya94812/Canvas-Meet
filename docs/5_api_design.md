> **Purpose:** Define all backend APIs, authentication, request/response formats, validation rules, error handling, and API conventions.

# 5 — API Design

## 5.1 Conventions

- **Base URL:** `http://localhost:8000` (dev). Configurable via `VITE_API_BASE_URL` on the frontend.
- **Auth:** All protected endpoints require `Authorization: Bearer <jwt>`. The WebSocket authenticates via a `?token=<jwt>` query parameter.
- **Content type:** `application/json` for REST bodies.
- **Errors:** Unhandled exceptions return `500` with `{ "detail": "Internal server error: ..." }` (CORS-safe). Handled errors return the standard FastAPI `{"detail": "..."}` shape with the appropriate status code.
- **CORS:** Allowed origins: `http://localhost:5173`, `http://localhost:3000` (configurable via `CORS_ORIGINS`).

## 5.2 REST endpoints

### Auth — `backend/app/routes/auth.py`

#### `GET /auth/login`
Returns the Google consent-screen URL.
```json
{ "auth_url": "https://accounts.google.com/o/oauth2/v2/auth?client_id=..." }
```

#### `POST /auth/google`
Exchange a Google authorization code for a Canvas-Meet JWT.

| | |
|---|---|
| **Body** | `GoogleAuthCode { code: str }` |
| **Response 200** | `TokenResponse { access_token, token_type: "bearer", user: UserOut }` |
| **400** | `Failed to exchange auth code` / `No access token returned` / `Google account has no email` |
| **502** | `Network error contacting Google` |
| **503** | `Failed to store user` (Redis down) |

Flow: backend → Google (exchange code) → Google (fetch userinfo) → Redis (`upsert_user`) → issue JWT (sub = email, 24 h).

#### `GET /auth/me`
Returns the current authenticated user's profile from Redis.
| | |
|---|---|
| **Auth** | Bearer |
| **Response 200** | `UserOut { name, email, profile_pic_url }` |
| **401** | Invalid/expired token |
| **404** | User not found |

### Rooms — `backend/app/routes/rooms.py`

#### `POST /rooms`
Create a new room (admin only — any authenticated user becomes the admin of the room they create).

| | |
|---|---|
| **Body** | `RoomCreate { room_name: str (1–64) }` |
| **Response 200** | `RoomOut { room_id, room_name, admin_email, invite_token }` |

The `invite_token` is a JWT (`type: "invite"`, 7-day expiry) used in the shareable link.

#### `GET /rooms/{room_id}`
Fetch room metadata.

| | |
|---|---|
| **Response 200** | `RoomOut` (`invite_token` present only if caller is the admin) |
| **404** | Room not found |

#### `POST /rooms/join-request`
A non-admin requests to join using an invite token.

| | |
|---|---|
| **Body** | `JoinRequest { invite_token: str }` |
| **Response 200** | `RoomOut` |
| **401** | Invalid invite token |
| **404** | Room not found |

Behavior: decodes the invite JWT → if caller is admin, returns the room → if already approved, returns the room → otherwise registers a pending `Participant` + adds to `join_requests`. The admin must approve over the WebSocket before the joiner becomes active.

#### `GET /rooms/{room_id}/participants`
List participants (supplementary REST endpoint; the frontend receives this via the WebSocket `participants` broadcast instead).

| | |
|---|---|
| **Response 200** | `list[Participant]` |
| **404** | Room not found |

#### `GET /rooms/{room_id}/messages`
List chat history (supplementary REST endpoint; the frontend receives this via the WebSocket replay on connect instead).

| | |
|---|---|
| **Response 200** | `list[ChatMessage-dict]` |
| **404** | Room not found |

### LiveKit — `backend/app/routes/livekit.py`

#### `GET /livekit/{room_id}/token`
Issue a LiveKit access token for audio/video.

| | |
|---|---|
| **Auth** | Bearer |
| **Response 200** | `{ token: str, url: str, permissions: Permissions }` |
| **403** | Not an approved participant |
| **404** | Room not found |
| **500** | LiveKit token generation failed |

The token grants `room_join`, `can_publish`, `can_subscribe` for the given room. Identity is `email.replace("@", "_at_")`.

## 5.3 WebSocket — `backend/app/routes/ws.py`

### `WS /ws/{room_id}?token=<jwt>`

A single bidirectional socket per client carries canvas, cursors, chat, and admin events.

#### Client → Server

| `type` | `payload` | Notes |
|--------|-----------|-------|
| `SCENE_UPDATE` | `{ elements: [...] }` | Only changed elements. Server merges (LWW) + relays. Requires `canvas` perm. |
| `MOUSE_LOCATION` | `{ pointer: {x,y}, button: "up"\|"down" }` | Live cursor relay. Never touches the scene. |
| `chat:send` | `{ content: str }` | Requires `chat` perm. Persisted to Redis. |
| `permissions:set` | `{ email, permissions }` | Admin only. Updates target's live cache. |
| `join:approve` | `{ email }` | Admin only. Marks participant approved. |
| `join:reject` | `{ email }` | Admin only. Removes participant. |
| `kick` | `{ email }` | Admin only. Removes participant. |

#### Server → Client

| `type` | `payload` | When |
|--------|-----------|------|
| `INIT` | `{ clientId, color }` | Once, on connect |
| `SCENE_INIT` | `{ elements: [...] }` | Full snapshot for late joiners (from in-memory store) |
| `SCENE_UPDATE` | `{ elements, by: email }` | Relayed delta from another user |
| `MOUSE_LOCATION` | `{ clientId, color, pointer, button, by, username }` | Relayed cursor |
| `USER_LEFT` | `{ clientId }` | Remove that cursor |
| `participants` | `[Participant, ...]` | On join/leave/permission change |
| `chat:message` | `ChatMessage` | New message |
| `permissions` | `{ email, permissions }` | A participant's perms changed |
| `join:request` | `{ email }` | Someone requested to join (admin sees this) |
| `join:pending` | `{ email }` | You are not yet approved |
| `join:approved` | `{ email }` | You (or someone) were approved |
| `join:rejected` | `{ email }` | You (or someone) were rejected |
| `kicked` | `{ email }` | You were removed |
| `error` | `{ message }` | Permission denied / unknown type |

#### Connect sequence

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server (ws.py)
    participant R as Redis
    participant M as SceneStore
    C->>S: WS connect ?token=jwt
    S->>S: decode JWT → email
    S->>R: room_exists, get_participant
    S->>S: assign clientId + color
    S->>C: INIT { clientId, color }
    S->>R: get_participants
    S->>C: participants [...]
    S->>M: scene.get(room) → hydrate_from_redis
    S->>C: SCENE_INIT { elements }
    S->>R: get_messages
    S->>C: chat:message (per message)
    S->>C: join:request (per pending)
    S->>S: broadcast participants to others
```

#### Close codes

| Code | Meaning |
|------|---------|
| `4401` | Missing/invalid token |
| `4403` | Not a participant |
| `4404` | Room not found |
| `1001` | Normal close (client left) |

## 5.4 Validation rules

- `room_name`: 1–64 chars (`RoomCreate` Field constraint).
- `email`: validated as `EmailStr` (pydantic[email]).
- `content` (chat): stripped; empty messages are dropped server-side.
- `permissions`: coerced into the `Permissions` model (four booleans).

## 5.5 Error handling

- A global `@app.exception_handler(Exception)` in `main.py` catches unhandled errors and returns a JSON 500 with CORS headers (so the browser sees a structured error instead of `net::ERR_FAILED`).
- Auth failures raise `HTTPException(401)` with `WWW-Authenticate: Bearer`.
- The LiveKit token endpoint wraps `livekit-api` errors in a 500 with a clear message.
