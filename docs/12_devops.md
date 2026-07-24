> **Purpose:** Document deployment, Docker, CI/CD, hosting, monitoring, logging, backups, environment variables, and scaling strategy.

# 12 — DevOps

## 12.1 Current state

Canvas-Meet is deployment-ready:

- **Backend:** ships with a `Dockerfile` + root `docker-compose.yml`. Builds and runs as a container (verified — healthcheck passes).
- **Frontend:** ships with `vercel.json` (SPA rewrite + PWA headers), a `manifest.webmanifest`, and a service worker (`sw.js`). Deploys to Vercel as a static PWA.
- **Redis & LiveKit:** expected as **external managed services** (Redis Cloud, LiveKit Cloud) — connection details via environment variables.

## 12.2 Environment variables

### Backend (`backend/.env` or env)

| Variable | Required | Example |
|----------|----------|---------|
| `GOOGLE_CLIENT_ID` | Yes | `<from Google Cloud Console>` |
| `GOOGLE_CLIENT_SECRET` | Yes | `<from Google Cloud Console>` |
| `GOOGLE_REDIRECT_URI` | Yes | `https://app.example.com/auth/callback` |
| `JWT_SECRET_KEY` | **Yes (prod)** | `<long random string>` |
| `REDIS_URL` | Yes | `redis://default:password@host:port` |
| `LIVEKIT_URL` | Yes | `wss://my-livekit.livekit.cloud` |
| `LIVEKIT_API_KEY` | Yes | `<LiveKit API key>` |
| `LIVEKIT_API_SECRET` | Yes | `<LiveKit API secret>` |
| `CORS_ORIGINS` | No | `["https://app.example.com"]` |

### Frontend (`frontend/.env` or build env)

| Variable | Required | Example |
|----------|----------|---------|
| `VITE_API_BASE_URL` | Yes (prod) | `https://api.example.com` |
| `VITE_GOOGLE_CLIENT_ID` | Yes | `<same as backend>` |
| `VITE_GOOGLE_REDIRECT_URI` | Yes | `https://app.example.com/auth/callback` |

> **Security:** `JWT_SECRET_KEY`, `GOOGLE_CLIENT_SECRET`, `LIVEKIT_API_SECRET`, and `REDIS_URL` must never be exposed to the frontend. Only `VITE_*` variables are bundled into the client.

## 12.3 Local development

```bash
# 1. Redis (local or cloud)
redis-server  # or use a Redis Cloud URL

# 2. Backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... JWT_SECRET_KEY=...
export REDIS_URL=redis://localhost:6379/0
export LIVEKIT_URL=... LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=...
uvicorn main:app --reload --port 8000

# 3. Frontend
cd frontend
npm install
export VITE_API_BASE_URL=http://localhost:8000
export VITE_GOOGLE_CLIENT_ID=... VITE_GOOGLE_REDIRECT_URI=http://localhost:5173/auth/callback
npm run dev
```

## 12.4 Docker setup (implemented)

### `backend/Dockerfile`
- Base: `python:3.11-slim`.
- Installs deps from `requirements.txt` (layer-cached), copies app code.
- Runs `uvicorn main:app --host 0.0.0.0 --port 8000`.
- Includes a `HEALTHCHECK` on `GET /` (30 s interval).
- `backend/.dockerignore` excludes `.venv/`, `__pycache__/`, `.env`, `tmp/`, logs.

### `docker-compose.yml` (repo root)
- Builds `./backend`, maps port `8000`, loads env from a root `.env` file.
- Redis and LiveKit are **external** — no internal service definitions.
- Run: `cp .env.example .env && docker compose up --build`.

### Build & run
```bash
# Build the backend image
docker build -t canvas-meet-backend:latest ./backend

# Run with env vars (or use docker compose up)
docker run --rm -p 8000:8000 \
  -e JWT_SECRET_KEY=... \
  -e REDIS_URL=redis://... \
  -e LIVEKIT_URL=wss://... \
  -e LIVEKIT_API_KEY=... \
  -e LIVEKIT_API_SECRET=... \
  canvas-meet-backend:latest
```

## 12.5 Frontend deployment — Vercel (PWA)

The frontend deploys to Vercel as a static PWA:

- **`frontend/vercel.json`** — build command (`npm run build`), output `dist/`, framework `vite`.
- **SPA rewrite:** `"/((?!assets/).*)"` → `/index.html` so deep links (`/meet/:roomId`, `/auth/callback`) and unknown paths all serve the SPA (no 404s — unknown routes fall back to home via the catch-all `<Navigate to="/" />`).
- **PWA:** `manifest.webmanifest` (installable, standalone display, theme color `#6366f1`) + `sw.js` service worker (app-shell precache, cache-first for hashed assets, network-only for API/WS).
- **Cache headers:** `/assets/*` get `max-age=31536000, immutable`; `sw.js` is `no-cache` so updates roll out immediately.

### Deploy steps
1. Push the repo to GitHub.
2. In Vercel, import the repo and set **Root Directory** to `frontend/`.
3. Set environment variables: `VITE_API_BASE_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_REDIRECT_URI`.
4. Deploy. Vercel auto-detects Vite and applies `vercel.json`.
5. Add the Vercel domain's `/auth/callback` URL to Google Cloud Console authorized redirect URIs.

## 12.6 Hosting options

| Component | Recommended | Notes |
|-----------|-------------|-------|
| Backend | Render / Railway / Fly.io / a small VM | Needs WebSocket support; single process for MVP |
| Frontend | Vercel / Netlify / Cloudflare Pages | Static `dist/`; SPA fallback required |
| Redis | Redis Cloud / Upstash | Managed, persistent |
| LiveKit | LiveKit Cloud | Managed SFU + TURN |

## 12.7 CI/CD (proposed)

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]
jobs:
  backend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: "3.11" }
      - run: pip install -r backend/requirements.txt
      - run: cd backend && python -c "from main import app"
  frontend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: "18" }
      - run: cd frontend && npm ci && npm run build
```

## 12.8 Logging

- `logging.basicConfig(level=INFO)` in `main.py`.
- Named loggers: `canvas-meet`, `ws`, `canvas-meet.auth`, `scene-store`.
- The global exception handler logs full tracebacks before returning a 500.
- **Production recommendation:** ship logs to a centralized service (Datadog, Logtail) and add request-id correlation.

## 12.9 Backups

- **Redis:** the canvas scene is backed up on a 2 s debounce (`scene_store.py`); chat messages are persisted on send. For full durability, enable Redis AOF or RDB snapshots on the managed instance.
- **No other data** needs backup — rooms are ephemeral and user identity comes from Google.

## 12.10 Scaling strategy

| Bottleneck | Current | Scaling path |
|------------|---------|--------------|
| Single process | `SceneStore` + `_conn_state` are process-local | Add a Redis pub/sub fan-out layer so multiple backend instances relay to each other; move `_conn_state` to Redis (with short TTL) |
| WebSocket connections | One per client per process | Horizontal scale behind a sticky-session LB (or use the pub/sub approach above) |
| LiveKit | External SFU | Scales independently; no backend change needed |
| Redis | Single instance | Redis Cluster for sharding by room_id (room keys are already namespaced) |

## 12.11 Monitoring (proposed)

- **Uptime:** health check on `GET /` + a LiveKit ping.
- **Metrics:** WS connections per room, messages/sec, Redis latency, LiveKit connection success rate.
- **Alerts:** error rate > 1%, Redis unreachable, LiveKit token issuance failures.
