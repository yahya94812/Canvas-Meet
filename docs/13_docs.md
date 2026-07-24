> **Purpose:** Maintain project documentation including setup instructions, architecture overview, API documentation, deployment guide, and troubleshooting.

# 13 — Docs Guide

## 13.1 Document index

The `/docs` folder is the single source of truth for the project. Each file has a focused purpose:

| File | Purpose |
|------|---------|
| `1_requirements.md` | Product vision, users, functional/non-functional requirements, scope |
| `2_agile.md` | Milestones, backlog, definition of done |
| `3_ux_design.md` | User flows, wireframes, interaction patterns |
| `4_db_design.md` | Redis schema, entities, data-access layer, convergence rule |
| `5_api_design.md` | REST + WebSocket API reference |
| `6_backend_arch.md` | Backend technology, folder structure, real-time core |
| `7_frontend_arch.md` | Frontend technology, routing, hooks, component architecture |
| `8_backend_implementation.md` | Backend modules, technical decisions, limitations |
| `9_frontend_implementation.md` | Frontend files, canvas sync, technical decisions |
| `10_ui_design.md` | Design tokens, components, accessibility |
| `11_testing.md` | E2E test, manual checklist, performance, security |
| `12_devops.md` | Environment, Docker, CI/CD, hosting, scaling |
| `13_docs.md` | This file — documentation guide |
| `14_prompts.md` | Reusable AI prompts |

## 13.2 Quick start

See `12_devops.md` §12.3 for the full local setup. In short:

```bash
# Backend
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export <env vars>  # see 12_devops.md §12.2
uvicorn main:app --reload --port 8000

# Frontend
cd frontend && npm install
export <VITE_ vars>
npm run dev
```

## 13.3 Architecture overview

```
React SPA  <──HTTP/WS──>  FastAPI  <──>  Redis (room/user state + canvas backup)
   │                          │
   └── LiveKit SDK ────────>  LiveKit Server (audio/video media)
```

- All real-time events (canvas, chat, cursors, permissions) flow over a **single WebSocket** per client.
- The backend keeps an **in-memory canonical scene store** (source of truth for new joiners); Redis is a **debounced backup**.
- Audio/video media flows **directly** between the client and LiveKit; the backend only issues access tokens.

See `6_backend_arch.md` and `7_frontend_arch.md` for details.

## 13.4 API documentation

- **REST:** see `5_api_design.md` for every endpoint, body, response, and error code.
- **WebSocket:** see `5_api_design.md` §5.3 for the full client↔server message protocol.
- **Interactive docs:** when the backend is running, FastAPI auto-generates OpenAPI docs at `http://localhost:8000/docs`.

## 13.5 Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| "Shared canvas not working" | `WebSocket.OPEN` is `undefined` in the bundled env | Use numeric `ws.readyState === 1` (already done) |
| AV badge stuck on "off" | `ConnectionState` compared as a number | Compare against the **string** enum (`"connected"`) (already done) |
| AV badge shows "error" on permission denial | Auto-publish failure treated as fatal | Use `publishWarning` (non-fatal) instead of `error` (already done) |
| Room 403 on reload | Room deleted on empty | Room is no longer deleted on empty; only the scene is flushed (already done) |
| Drawing feels laggy | Redis write per keystroke | In-memory store + debounced backup (already done) |
| Same user can't join from two tabs | ConnectionManager keyed by email | Keyed by `client_id` now (already done) |
| Permission change needs reconnect | Hot path read a stale local var | Shared `_conn_state` registry updated live (already done) |
| `net::ERR_FAILED` on backend errors | Unhandled exception drops the connection | Global exception handler returns JSON 500 with CORS (already done) |
| Google OAuth redirect fails | Using HashRouter | Use `BrowserRouter` + `historyApiFallback` (already done) |

## 13.6 Contributing / doc maintenance

- When you change the protocol, update `5_api_design.md` and the relevant memory note.
- When you add a feature, update `1_requirements.md` (if user-facing) and `8`/`9_implementation.md`.
- When you change the schema, update `4_db_design.md`.
- Keep the "Status: complete" / "shipped" markers in `2_agile.md` accurate.

## 13.7 External references

- **Excalidraw:** https://docs.excalidraw.com
- **LiveKit (client):** https://docs.livekit.io/home/client/data
- **LiveKit (server SDK):** https://docs.livekit.io/home/server/server-sdks
- **FastAPI WebSockets:** https://fastapi.tiangolo.com/advanced/websockets/
- **Redis (async):** https://redis-py.readthedocs.io/en/stable/
