# Canvas-Meet

Platform for sharing live room with shared whiteboard canvas (drawing + writing) + live audio + live video + real-time messaging.

Built with **FastAPI + Redis + WebSockets + JWT + Google OAuth** on the backend and **React + Vite + Excalidraw + LiveKit** on the frontend.

---

## Features

- 🔐 **Google OAuth** login (JWT sessions)
- 🏠 **Create rooms** with a secure, shareable invite link (JWT-encoded)
- 🔗 **Join rooms** via invite link (admin approval required for non-admins)
- 🎨 **Shared whiteboard** powered by Excalidraw, synced in real time over WebSockets
- 🎙️ **Live audio + video** powered by LiveKit
- 💬 **Real-time messaging** over WebSockets, persisted in Redis
- ⚙️ **Admin permissions panel** — grant/revoke canvas, audio, video, chat per participant; kick users
- 🧹 **Resilient rooms** — the canvas survives reloads and restarts (Redis backup); rooms persist until explicitly ended

---

## Architecture

```
React SPA  <──HTTP/WS──>  FastAPI  <──>  Redis (room/user state)
   │                          │
   └── LiveKit SDK ────────>  LiveKit Server (audio/video)
```

- All real-time events (canvas, chat, permissions, join requests) flow over a single WebSocket per room.
- The backend checks permissions before broadcasting, then persists state to Redis as a backup.
- Rooms are namespaced in Redis under `room:{room_id}:*`.

---

## Prerequisites

- Python 3.11+
- Node.js 18+
- Redis (local or cloud) — `redis://localhost:6379/0`
- A LiveKit server (optional for audio/video; the rest works without it)
- Google OAuth credentials

### Google OAuth setup
1. Go to https://console.cloud.google.com/apis/credentials
2. Create an OAuth 2.0 Client ID (type: **Web application**)
3. Add `http://localhost:5173/auth/callback` to **Authorized redirect URIs**
4. Copy the Client ID and Secret into `backend/.env` and `frontend/.env`

### LiveKit setup (optional)
- Run a local LiveKit server: `docker run --rm -p 7880:7880 -p 7881:7881 -e LIVEKIT_KEYS=devkey:secret livekit/livekit-server`
- Or use LiveKit Cloud and set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` in `backend/.env`

---

## Setup & Run

### 1. Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Configure environment (edit values)
cp .env.example .env

# Run
uvicorn main:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install

# Configure environment (edit values)
# VITE_API_BASE_URL, VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_REDIRECT_URI

npm run dev
```

Open http://localhost:5173

### 3. Redis
Make sure Redis is running:
```bash
redis-server   # or: docker run --rm -p 6379:6379 redis
```

---

## How it works

1. **Login** — click *Login* → *Continue with Google*. After OAuth, the backend issues a JWT stored in `localStorage`.
2. **Create Room** — name a room → *Generate Link* → share the invite URL → *Join* to enter.
3. **Join Room** — paste an invite link → the admin must approve your request from the **Permissions** tab.
4. **In the room** — draw on the shared canvas, send chat messages, and (if LiveKit is configured) use mic/camera/screen-share.
5. **Admin controls** — open the **Permissions** tab to approve join requests, toggle per-user permissions, or remove participants.
6. **Persistence** — the canvas is backed up to Redis on a debounce; when everyone leaves the scene is flushed but the room is **not** deleted, so a reload restores it.

---

## Project structure

```
backend/
  main.py                 # FastAPI app + router wiring
  requirements.txt
  .env / .env.example
  app/
    config.py             # Settings (env-driven)
    schemas.py            # Pydantic models
    security.py           # JWT create/decode, dependencies
    db.py                 # Redis persistence layer
    ws_manager.py         # In-memory WS connection manager
    routes/
      auth.py             # Google OAuth + /me
      rooms.py            # Create/get/join rooms
      ws.py               # WebSocket endpoint (canvas, chat, perms)
      livekit.py          # LiveKit token issuance

frontend/
  src/
    api.js                # REST + WS URL helpers
    App.jsx               # Routes (BrowserRouter)
    auth/                 # AuthContext, ProtectedRoute
    hooks/
      useRoomSocket.js    # Room WebSocket hook
      useLiveKit.js       # LiveKit audio/video hook
    components/
      Modal.jsx, AuthPopup.jsx, JoinRoomPopup.jsx, CreateRoomPopup.jsx
      Whiteboard.jsx, VideoTile.jsx, VideoPanel.jsx, ChatPanel.jsx, PermissionsPanel.jsx
    pages/
      Home.jsx            # Landing + popups
      Callback.jsx        # Google OAuth callback
      Meet.jsx            # Room interface
```

---

## API summary

| Method | Path | Description |
|--------|------|-------------|
| GET  | `/auth/login` | Returns Google OAuth URL |
| POST | `/auth/google` | Exchange Google auth code for JWT |
| GET  | `/auth/me` | Current user profile (JWT) |
| POST | `/rooms` | Create a room (admin) |
| GET  | `/rooms/{id}` | Get room metadata |
| POST | `/rooms/join-request` | Request to join via invite token |
| GET  | `/rooms/{id}/participants` | List participants |
| GET  | `/rooms/{id}/messages` | List chat history |
| GET  | `/livekit/{id}/token` | Get LiveKit token |
| WS   | `/ws/{id}?token=...` | Real-time room channel |

---

## Deployment

### Backend — Docker

The backend ships with a `Dockerfile` and a root `docker-compose.yml`. Redis and LiveKit are expected to be **external managed services** (Redis Cloud, LiveKit Cloud).

```bash
# 1. Configure environment at the repo root
cp .env.example .env      # then edit with your real secrets

# 2. Build and run the backend container
docker compose up --build -d

# 3. Verify
 curl http://localhost:8000/   # → {"status":"ok","service":"canvas-meet"}
```

The container exposes port `8000`, runs `uvicorn main:app`, and includes a healthcheck on `GET /`. See `docs/12_devops.md` for the full environment variable reference and scaling notes.

### Frontend — Vercel (PWA)

The frontend is a static SPA configured for Vercel via `frontend/vercel.json`:

- **Build:** `npm run build` → `dist/`
- **SPA fallback:** all non-asset routes rewrite to `/index.html` (so deep links like `/meet/:roomId` and `/auth/callback` work, and unknown paths fall back to home instead of a 404).
- **PWA:** `manifest.webmanifest` + `sw.js` (service worker) make the app installable and offline-capable. Static assets are cached with a 1-year immutable cache header.

Deploy steps:

1. Push the repo to GitHub.
2. In Vercel, import the repo and set the **Root Directory** to `frontend/`.
3. Set the environment variables (Project → Settings → Environment Variables):
   - `VITE_API_BASE_URL` — your deployed backend URL (e.g. `https://api.example.com`)
   - `VITE_GOOGLE_CLIENT_ID` — your Google OAuth client ID
   - `VITE_GOOGLE_REDIRECT_URI` — `https://<your-vercel-domain>/auth/callback`
4. Deploy. Vercel auto-detects Vite and uses `vercel.json` for the build + rewrites.

> **Google OAuth:** add your Vercel domain's `/auth/callback` URL to **Authorized redirect URIs** in the Google Cloud Console, and set the same value as `GOOGLE_REDIRECT_URI` on the backend.

---

## License

See [LICENSE](LICENSE). 
