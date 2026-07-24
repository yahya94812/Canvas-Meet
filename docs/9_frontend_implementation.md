> **Purpose:** Track frontend implementation tasks, UI components, pages, API integration, validation, and progress.

# 9 — Frontend Implementation

## 9.1 Status: complete

All frontend features described in `1_requirements.md` are implemented and verified in the browser. The production build (`npm run build`) succeeds.

## 9.2 Implemented files

### Entry & routing
- `src/main.jsx` — `ReactDOM.createRoot` + `<React.StrictMode>` + `<AuthProvider>`.
- `src/App.jsx` — `BrowserRouter` with routes `/`, `/auth/callback`, `/join`, `/meet/:roomId` (protected), and a catch-all redirect to `/`.
- `vite.config.js` — `historyApiFallback: true` so deep links/refreshes serve `index.html`.

### Auth
- `src/auth/AuthContext.jsx` — `token` / `user` / `intent` persisted in `localStorage`; exposes `login`, `logout`, `setPendingIntent`, `consumeIntent`.
- `src/auth/ProtectedRoute.jsx` — redirects to `/` if not authenticated.

### API layer
- `src/api.js` — six fetch wrappers: `exchangeGoogleCode`, `createRoom`, `getRoom`, `requestJoin`, `getLiveKitToken`, `roomWsUrl`. All attach `Authorization: Bearer <token>`.

### Hooks
- `src/hooks/useRoomSocket.js` — WebSocket connection + state (see `7_frontend_arch.md` §7.6).
- `src/hooks/useLiveKit.js` — LiveKit room + media controls (see `7_frontend_arch.md` §7.6).

### Components
- `src/components/Whiteboard.jsx` — Excalidraw wrapper + canvas sync (see below).
- `src/components/VideoPanel.jsx` — 2-column grid of `VideoTile`s.
- `src/components/VideoTile.jsx` — attaches LiveKit video/audio tracks.
- `src/components/ChatPanel.jsx` — messages list + input.
- `src/components/PermissionsPanel.jsx` — admin permission toggles.
- `src/components/Modal.jsx` — reusable modal shell.
- `src/components/AuthPopup.jsx` — Google sign-in popup.
- `src/components/CreateRoomPopup.jsx` — room creation + invite link.
- `src/components/JoinRoomPopup.jsx` — paste invite link to join.

### Pages
- `src/pages/Home.jsx` — landing page with create/join/login + intent resume.
- `src/pages/Callback.jsx` — OAuth redirect handler.
- `src/pages/Meet.jsx` — the live room (top bar, whiteboard, sidebar, call controls).

## 9.3 `Whiteboard.jsx` — canvas sync implementation

### Reconciliation (`reconcileElements`)
- Builds an `id → index` map of the local array **once**.
- For each remote element: append if new, splice in if changed (LWW), skip if stale.
- Only copies the array if something actually changed (fast path for small deltas). O(n + m).

### Local edit → delta
- `handleChange` diffs each element's `version` against `lastBroadcastVersion`.
- Changed elements are buffered in `pendingDelta` (keyed by id, so rapid re-edits overwrite).
- `scheduleFlush` fires a **16 ms** trailing throttle that sends the buffered delta via `onCanvasDiff` → `useRoomSocket.sendCanvasDiff`.

### Remote delta → local
- On `canvasDiff`, sets `applyingRemote = true`, reconciles, calls `updateScene`, and resets `applyingRemote` **synchronously** in `finally` (no `setTimeout(0)` — avoids a one-tick delay on local edits).

### Cursors
- `onPointerUpdate` is throttled to **16 ms** and sent via `onPointer` → `useRoomSocket.sendPointer`.
- Remote cursors are projected to screen coords using local `scrollX/scrollY/zoom` and rendered as a pure-CSS overlay (never re-renders the canvas).

### Permission enforcement
- `viewModeEnabled={!canEdit}` puts Excalidraw in view-only mode when the canvas permission is revoked.
- A banner reads "Canvas editing is disabled for you".

## 9.4 `Meet.jsx` — room page implementation

- Fetches room metadata (`getRoom`) and the LiveKit token (`getLiveKitToken`, only once approved).
- Wires `useRoomSocket` + `useLiveKit` + the sidebar components.
- `AvcStatus` badge compares `connectionState` against the **string** enum (`"connected"`, `"connecting"`, etc.) — not numbers.
- Waiting screen when `ws.pending && !isApproved`.
- Redirects home on `ws.kicked`.
- `Spotlight` for a pinned video; `CallControls` for mic/cam/share/leave.

## 9.5 Key technical decisions

| Decision | Rationale |
|----------|-----------|
| `BrowserRouter` (not HashRouter) | Google OAuth redirects to `/auth/callback`; hash routing would break the redirect. |
| Numeric `ws.readyState === 1` | `WebSocket.OPEN` can be `undefined` in bundled/sandboxed environments. |
| LiveKit `ConnectionState` as strings | livekit-client uses a string enum (`"connected"`, not `3`). |
| `publishWarning` separate from `error` | A camera/mic permission denial is non-fatal; the connection stays live. |
| StrictMode-safe cleanup | `cancelled` flag guards async state updates; cleanup does not reset `connectionState` (avoids racing the second mount). |
| 16 ms throttles | ~60 fps for both canvas deltas and cursors → real-time feel. |
| Synchronous `applyingRemote` reset | Avoids a one-tick delay on local edits after applying a remote delta. |

## 9.6 How to run

```bash
cd frontend
npm install
# Set env: VITE_API_BASE_URL, VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_REDIRECT_URI
npm run dev      # port 5173
npm run build    # production build → dist/
```

## 9.7 Known limitations

- Excalidraw produces large JS chunks (~1.8 MB main bundle) — expected for this library; code-splitting is a future optimization.
- No unit tests for components (the E2E WS test covers the backend; frontend is verified manually + via build).
- Inline styles are used heavily for layout; a migration to CSS modules could improve maintainability.
