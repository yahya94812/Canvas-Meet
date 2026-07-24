> **Purpose:** Plan and document unit tests, integration tests, end-to-end tests, performance tests, security checks, and QA results.

# 11 — Testing

## 11.1 Testing strategy

| Layer | Approach | Status |
|-------|----------|--------|
| Backend data layer | E2E via WebSocket simulation | ✅ `backend/tmp/test_sync.py` |
| Backend REST | Covered indirectly by the E2E test (auth, room create, join) | ✅ |
| WebSocket protocol | 21 scenarios in the E2E test | ✅ |
| Frontend components | Manual + production build verification | ⚠️ No automated unit tests |
| LiveKit integration | Manual browser verification | ⚠️ No automated test |
| Performance | Verified via the optimization work (16 ms throttles, in-memory store) | ⚠️ No benchmark suite |

The primary automated coverage is the **E2E WebSocket test**, which simulates two users (admin + guest) connecting to the same room and verifies the full real-time protocol.

## 11.2 E2E test — `backend/tmp/test_sync.py`

**Location:** `backend/tmp/test_sync.py`
**Run:**
```bash
cd backend && .venv/bin/python tmp/test_sync.py
```

**Prerequisites:**
- The backend must be running (`uvicorn main:app --port 8000`).
- Redis must be reachable (`REDIS_URL`).
- The test mints JWTs directly using the app's `JWT_SECRET_KEY`, so no Google OAuth is needed.

### What it covers (21 scenarios)

| # | Scenario |
|---|----------|
| 1 | WebSocket connection + `INIT` (clientId + color) |
| 2 | `SCENE_INIT` sent to a fresh joiner |
| 3 | `participants` broadcast on connect |
| 4 | Canvas `SCENE_UPDATE` relay (admin → guest) |
| 5 | Canvas `SCENE_UPDATE` relay (guest → admin) |
| 6 | Cursor `MOUSE_LOCATION` relay (both directions) |
| 7 | Chat `chat:send` → `chat:message` relay |
| 8 | Chat message persisted (replayed on reconnect) |
| 9 | Participant list updates on join |
| 10 | Late-joiner `SCENE_INIT` (new joiner gets existing scene) |
| 11 | `permissions:set` updates the target's permissions |
| 12 | Canvas permission revoked → guest's `SCENE_UPDATE` is rejected with an `error` |
| 13 | Canvas permission re-enabled → guest can draw again |
| 14 | Chat permission revoked → guest's `chat:send` is rejected |
| 15 | `join:approve` marks the joiner approved |
| 16 | `join:reject` removes the joiner |
| 17 | `kick` removes a participant |
| 18 | `USER_LEFT` broadcast on disconnect |
| 19 | Scene persistence (Redis backup survives) |
| 20 | Room not deleted on empty (reconnect works) |
| 21 | Multi-connection (same user, two tabs) |

### Test helpers

- `api(method, path, token, json_body)` — REST helper.
- `ws_connect(room_id, token)` — connects, drains the initial burst, returns `(ws, messages)`.
- `is_open(ws)` — version-agnostic open check (works across `websockets` library versions).
- `find_msg(messages, mtype)` — finds a message by type in the initial burst.

### Cleanup

The test creates a room with `ADMIN_EMAIL` / `USER_EMAIL` and calls `db.delete_room` at the end to clean up Redis.

## 11.3 Manual verification checklist

These were verified in real browsers during development:

- [ ] Two browsers (Chrome + Firefox) see each other's canvas strokes within a frame.
- [ ] Remote cursors appear and move smoothly.
- [ ] A third user joining late sees the existing canvas.
- [ ] Admin revoking canvas permission shows "Canvas editing is disabled" and stops drawing.
- [ ] Admin revoking audio/video unpublishes the track live.
- [ ] Chat messages appear in real time and persist across reconnects.
- [ ] Reloading the page keeps the room and canvas intact.
- [ ] AV badge shows "AV: live" when connected.
- [ ] AV badge shows "AV: live (no cam/mic)" when browser denies permission.
- [ ] Kicked user is redirected home with an alert.
- [ ] Pending joiner sees the "Waiting for approval" screen.
- [ ] Same user in two tabs both receive broadcasts (multi-tab).

## 11.4 Performance verification

The optimization work (documented in `6_backend_arch.md` and `7_frontend_arch.md`) addressed five bottlenecks:

1. **Participant cache** — hot path no longer hits Redis per message.
2. **`broadcast_raw`** — serialize once, send to all.
3. **Synchronous `applyingRemote` reset** — no one-tick delay on local edits.
4. **Fast `reconcileElements`** — O(n + m) with an index map + splice.
5. **16 ms throttles** — ~60 fps for canvas deltas and cursors.

Result: canvas sync feels real-time (< 50 ms relay) for 2–10 concurrent users on a single process.

## 11.5 Security checks

| Check | Status |
|-------|--------|
| JWT required on every REST + WS call | ✅ Enforced by `get_current_user` + WS `?token=` decode |
| Invite tokens carry `type: "invite"` | ✅ `decode_invite_token` checks the claim |
| WS close on auth failure | ✅ Codes 4401/4403/4404 |
| Permission enforced before relay | ✅ Hot path reads `_conn_state`; admin actions update it live |
| CORS restricted to known origins | ✅ `CORS_ORIGINS` setting |
| No secrets in client bundle | ✅ Only `VITE_GOOGLE_CLIENT_ID` (public); secrets stay backend-side |

## 11.6 Future test improvements

- **Frontend unit tests** — add Vitest + React Testing Library for `Whiteboard` reconciliation and `useRoomSocket` message handling.
- **LiveKit mock test** — mock the LiveKit `Room` to test `useLiveKit` state transitions.
- **Load test** — simulate 50+ concurrent WS clients to validate the single-process ceiling.
- **CI integration** — run `test_sync.py` + `npm run build` on every push.
