> **Purpose:** Design the database schema, entities, relationships, constraints, indexes, migrations, and seed data.

# 4 — Database Design

## 4.1 Choice of store

Canvas-Meet uses **Redis** as its sole data store. There is no relational database. Redis was chosen because:

- All room state is **ephemeral, keyed, and fast-changing** — ideal for hash/list/set structures.
- The hot path (canvas deltas, cursors) does **not** touch Redis at all (an in-memory store is the source of truth; Redis is only a debounced backup). Redis therefore only needs to handle low-frequency reads/writes.
- Single-process FastAPI + a single Redis connection pool is sufficient for the MVP scale.

## 4.2 Connection

A single async connection pool is created lazily in `backend/app/db.py`:

```python
_pool: redis.Redis | None = None

def get_redis() -> redis.Redis:
    global _pool
    if _pool is None:
        _pool = redis.from_url(settings.REDIS_URL, decode_responses=True)
    return _pool
```

`decode_responses=True` means all values come back as Python `str` (not `bytes`), so JSON payloads are parsed directly.

## 4.3 Key namespace

Every room lives under a unique namespace `room:{room_id}:*`. A global set `rooms` tracks all live room ids.

```
rooms                         SET     { room_id, room_id, ... }       ← all live rooms
room:{id}:meta                HASH    { room_name, admin_email }
room:{id}:users               HASH    { email -> JSON(Participant) }
room:{id}:canvas              STRING  JSON({ "elements": [...] })     ← debounced backup
room:{id}:messages            LIST    [ JSON(ChatMessage), ... ]      ← last 500
room:{id}:join_requests       SET     { email, email, ... }           ← pending joiners
users                         HASH    { email -> JSON({name,email,profile_pic_url}) }  ← global OAuth users
```

### Visual schema

```mermaid
erDiagram
    ROOMS ||--o{ ROOM_META : "sismember"
    ROOM_META ||--o{ PARTICIPANTS : "room:{id}"
    ROOM_META ||--|| CANVAS : "room:{id}:canvas"
    ROOM_META ||--o{ MESSAGES : "room:{id}:messages"
    ROOM_META ||--o{ JOIN_REQUESTS : "room:{id}:join_requests"
    USERS ||--o{ PARTICIPANTS : "email"

    ROOMS {
        string room_id PK
    }
    ROOM_META {
        string room_id PK
        string room_name
        string admin_email
    }
    PARTICIPANTS {
        string email PK
        string name
        string profile_pic_url
        json permissions
        bool is_admin
        bool approved
    }
    CANVAS {
        string room_id PK
        json elements
    }
    MESSAGES {
        string room_id PK
        string sender
        string email
        string content
        float timestamp
    }
    JOIN_REQUESTS {
        string room_id PK
        string email
    }
    USERS {
        string email PK
        string name
        string profile_pic_url
    }
```

## 4.4 Entities (Pydantic models)

Defined in `backend/app/schemas.py`:

### Participant
```python
class Participant(BaseModel):
    name: str
    email: EmailStr
    profile_pic_url: str | None = None
    permissions: Permissions = Permissions()
    is_admin: bool = False
    approved: bool = False
```

### Permissions
```python
class Permissions(BaseModel):
    canvas: bool = True
    audio: bool = True
    video: bool = True
    chat: bool = True
```

### ChatMessage
```python
class ChatMessage(BaseModel):
    sender: str
    email: str
    content: str
    timestamp: float  # epoch seconds
```

### Room meta
Stored as a Redis hash, returned as `RoomOut`:
```python
class RoomOut(BaseModel):
    room_id: str
    room_name: str
    admin_email: str
    invite_token: str | None = None  # present only when created/fetched by admin
```

## 4.5 Data-access layer (`db.py`)

All Redis access goes through typed async functions in `backend/app/db.py`. The WS layer and REST routes never call Redis directly.

| Function | Redis op | Purpose |
|----------|----------|---------|
| `upsert_user` | `HSET users` | Store/update a global OAuth user |
| `get_user_by_email` | `HGET users` | Fetch a user by email |
| `create_room` | `HSET meta`, `SADD rooms`, `add_participant` | Create room + add admin |
| `room_exists` | `SISMEMBER rooms` | Check a room id is live |
| `get_room_meta` | `HGETALL meta` | Return `{room_id, room_name, admin_email}` |
| `delete_room` | `KEYS room:{id}:*` + `DEL` + `SREM rooms` | Remove a room entirely (test teardown) |
| `add_participant` | `HSET users` | Add/update a participant |
| `remove_participant` | `HDEL users` | Remove a participant |
| `get_participant` | `HGET users` | Fetch one participant |
| `get_participants` | `HGETALL users` | Fetch all participants |
| `update_permissions` | `get_participant` + `add_participant` | Update a participant's permissions |
| `approve_participant` | `get_participant` + `add_participant` | Mark a participant approved |
| `add_join_request` | `SADD join_requests` | Register a pending joiner |
| `remove_join_request` | `SREM join_requests` | Remove a pending joiner |
| `get_join_requests` | `SMEMBERS join_requests` | List pending joiners |
| `get_canvas_state` | `GET canvas` | Read the debounced canvas backup |
| `set_canvas_state` | `SET canvas` | Write the debounced canvas backup |
| `add_message` | `RPUSH messages` + `LTRIM -500 -1` | Append a chat message (capped at 500) |
| `get_messages` | `LRANGE messages 0 -1` | Read chat history |

## 4.6 The canvas backup — design rule

> **Redis is ONLY a backup.** The in-memory `SceneStore` (`backend/app/scene_store.py`) is the source of truth for new joiners. Redis is written on a **2-second debounce** so the scene survives a server restart. **Never** write Redis on every keystroke — that was the original performance bottleneck.

The canvas backup is stored as:
```json
{ "elements": [ { "id": "...", "version": 3, "versionNonce": 42, ... }, ... ] }
```

## 4.7 Convergence rule (last-write-wins)

Both the server (`scene_store.should_discard_remote`) and the client (`Whiteboard.jsx shouldDiscardRemote`) use the same deterministic rule to merge elements:

```
if local.version > remote.version:        discard remote
if local.version == remote.version:       discard the one with HIGHER versionNonce
                                           (lower versionNonce wins)
```

This guarantees every client and the server converge to the identical scene.

## 4.8 Constraints & invariants

| Invariant | Enforced by |
|-----------|-------------|
| Room ids are unique 16-char hex | `rooms.py _make_room_id` (sha256 of email+name+time) |
| Admin is always approved with full perms | `db.create_room` adds admin with `Permissions()` + `approved=True` |
| Messages capped at 500 | `db.add_message` runs `LTRIM -500 -1` after `RPUSH` |
| Invite tokens carry `type: "invite"` | `security.create_invite_token` + `decode_invite_token` checks the claim |
| Room not deleted on empty | `ws.py` finally block only flushes scene + drops in-memory store |

## 4.9 Migrations & seed data

There are **no migrations** (Redis is schema-less) and **no seed data**. Rooms and users are created at runtime. The E2E test (`backend/tmp/test_sync.py`) creates its own test room and cleans up with `db.delete_room` afterward.
