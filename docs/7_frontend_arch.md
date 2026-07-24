> **Purpose:** Design the frontend architecture including routing, folder structure, state management, API layer, authentication flow, and reusable components.

# 7 — Frontend Architecture

## 7.1 Technology choices

| Concern | Choice | Why |
|---------|--------|-----|
| UI library | **React 19** | Latest concurrent features, StrictMode |
| Build tool | **Vite 8** | Fast HMR, SPA fallback for deep links |
| Routing | **react-router-dom 7** | `BrowserRouter` for OAuth redirect to `/auth/callback` |
| Canvas | **Excalidraw 0.18** | React 19-compatible; rich whiteboard |
| Audio/video | **livekit-client 2.x** | Direct client ↔ LiveKit media flow |
| State | **React hooks + context** | No external state library needed |
| Styling | **CSS variables + inline styles** | Lightweight design system (see `10_ui_design.md`) |

## 7.2 Folder structure

```
frontend/
├── index.html
├── package.json
├── vite.config.js            # SPA historyApiFallback for deep links
└── src/
    ├── main.jsx              # ReactDOM root + AuthProvider + StrictMode
    ├── App.jsx               # BrowserRouter + routes
    ├── api.js                # REST helpers (fetch wrappers)
    ├── index.css             # Design tokens + base styles
    ├── auth/
    │   ├── AuthContext.jsx   # token/user/intent in localStorage
    │   └── ProtectedRoute.jsx
    ├── hooks/
    │   ├── useRoomSocket.js  # WebSocket connection + state
    │   └── useLiveKit.js     # LiveKit room + media controls
    ├── components/
    │   ├── Whiteboard.jsx    # Excalidraw wrapper + canvas sync
    │   ├── VideoPanel.jsx    # Grid of video tiles
    │   ├── VideoTile.jsx     # Attaches LiveKit tracks to <video>/<audio>
    │   ├── ChatPanel.jsx     # Messages list + input
    │   ├── PermissionsPanel.jsx # Admin permission toggles
    │   ├── Modal.jsx         # Reusable modal shell
    │   ├── AuthPopup.jsx     # Google sign-in popup
    │   ├── CreateRoomPopup.jsx
    │   └── JoinRoomPopup.jsx
    └── pages/
        ├── Home.jsx          # Landing (create/join/login)
        ├── Callback.jsx      # OAuth redirect handler
        └── Meet.jsx          # The live room
```

## 7.3 Routing (`App.jsx`)

```jsx
<BrowserRouter>
  <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/auth/callback" element={<Callback />} />
    <Route path="/join" element={<Home />} />           // deep-link entry
    <Route path="/meet/:roomId" element={
      <ProtectedRoute><Meet /></ProtectedRoute>
    } />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
</BrowserRouter>
```

`BrowserRouter` (not HashRouter) is required so Google's redirect to `/auth/callback` works. `vite.config.js` sets `historyApiFallback: true` so deep links/refreshes serve `index.html`.

## 7.4 Authentication (`auth/AuthContext.jsx`)

A React context persists three things in `localStorage`:

| Key | Value |
|-----|-------|
| `access_token` | JWT |
| `user` | `{ name, email, profile_pic_url }` |
| `cm_intent` | `"join"` \| `"create"` (resume after OAuth) |

`AuthProvider` exposes `token`, `user`, `isAuthenticated`, `login`, `logout`, `intent`, `setPendingIntent`, `consumeIntent`. `ProtectedRoute` redirects to `/` if not authenticated.

## 7.5 API layer (`api.js`)

Thin `fetch` wrappers. All functions read `VITE_API_BASE_URL` (default `http://localhost:8000`) and attach `Authorization: Bearer <token>`.

| Export | Used by |
|--------|---------|
| `exchangeGoogleCode(code)` | `Callback.jsx` |
| `createRoom(token, roomName)` | `Home.jsx` |
| `getRoom(token, roomId)` | `Meet.jsx` |
| `requestJoin(token, inviteToken)` | `Home.jsx` |
| `getLiveKitToken(token, roomId)` | `Meet.jsx` |
| `roomWsUrl(roomId, token)` | `useRoomSocket.js` |

> Participants and messages arrive via the WebSocket (not REST), so there are no `listParticipants` / `listMessages` helpers.

## 7.6 State management

There is no Redux/Zustand. State lives in two hooks:

### `useRoomSocket(roomId, token, email)` — `hooks/useRoomSocket.js`
Manages the WebSocket and exposes:
- `connected`, `participants`, `messages`
- `canvasState` (full SCENE_INIT snapshot), `canvasDiff` (incremental SCENE_UPDATE)
- `remoteCursors` (`{ clientId: { color, pointer, username } }`)
- `myClientId`, `myColor`, `joinRequests`, `kicked`, `pending`
- Senders: `sendCanvasDiff(elements)`, `sendPointer(pointer, button)`, `sendChat(content)`, `setPermissions`, `approveJoin`, `rejectJoin`, `kickUser`

Implementation notes:
- Uses **numeric** `ws.readyState === 1` (not `WebSocket.OPEN`, which can be `undefined` in bundled/sandboxed environments).
- StrictMode-safe: a `cancelled` flag guards state updates; cleanup only closes the socket if it's `0` (connecting) or `1` (open).

### `useLiveKit(token, url, enabled, permissions)` — `hooks/useLiveKit.js`
Manages the LiveKit `Room` and exposes:
- `participants`, `localParticipant`, `isMicOn`, `isCamOn`, `isSharing`
- `connectionState` (LiveKit **string** enum), `error`, `publishWarning`
- `toggleMic`, `toggleCam`, `toggleScreenShare`

Implementation notes:
- `ConnectionState` is a **string** enum (`"connected"`, not `3`).
- Auto-publishes camera/mic on connect (if permitted). A permission denial is **non-fatal** — stored in `publishWarning` so the badge shows "AV: live (no cam/mic)".
- StrictMode-safe: cleanup does **not** reset `connectionState` (avoids racing the second mount); `.then()`/`.catch()` are guarded by `cancelled`.
- Reacts to permission changes: if the admin revokes audio/video, the corresponding local track is unpublished live.

## 7.7 Component architecture

```mermaid
flowchart TD
    Meet[Meet.jsx] --> WS[useRoomSocket]
    Meet --> LK[useLiveKit]
    Meet --> WB[Whiteboard]
    Meet --> VP[VideoPanel]
    Meet --> CP[ChatPanel]
    Meet --> PP[PermissionsPanel]
    VP --> VT[VideoTile]
    WB -->|onCanvasDiff| WS
    WB -->|onPointer| WS
    CP -->|onSend| WS
    PP -->|onSetPermissions/onApprove/onReject/onKick| WS
    LK -->|tracks| VT
```

### `Whiteboard.jsx` — canvas sync
- Wraps `<Excalidraw>` and reconciles remote deltas with last-write-wins (`reconcileElements`).
- Diffs local `onChange` by element `version`, buffers changed elements, and flushes them as a `SCENE_UPDATE` delta on a **16 ms** (~60 fps) trailing throttle.
- Projects remote cursors to screen coords using local `scrollX/scrollY/zoom` and renders them as a pure-CSS overlay (never re-renders the canvas).
- `applyingRemote` ref is reset **synchronously** in the `finally` block (not `setTimeout(0)`) so local edits aren't delayed.
- `viewModeEnabled={!canEdit}` enforces the canvas permission at the Excalidraw level.

### `VideoPanel.jsx` / `VideoTile.jsx`
- `VideoPanel` renders a 2-column grid of `VideoTile`s (local + remote).
- `VideoTile` attaches the video track to a `<video>` and the audio track to an `<audio>` **for remote participants only** (local audio is never attached to avoid echo). Double-click pins to the spotlight.

### `ChatPanel.jsx`
- Auto-scrolls to the bottom on new messages; disables input when `canChat` is false.

### `PermissionsPanel.jsx`
- Admin-only. Shows pending join requests (Approve/Reject) and per-participant permission toggles (✏️ 🎤 📹 💬) + a kick (✕) button.

## 7.8 Data flow summary

| Event | Path |
|-------|------|
| Local canvas edit | `Whiteboard` → `useRoomSocket.sendCanvasDiff` → WS `SCENE_UPDATE` → server relays → others' `Whiteboard` reconciles |
| Remote canvas edit | server `SCENE_UPDATE` → `useRoomSocket.canvasDiff` → `Whiteboard` reconciles |
| Local cursor | `Whiteboard` → `useRoomSocket.sendPointer` → WS `MOUSE_LOCATION` → server relays → others' `Whiteboard` overlay |
| Chat | `ChatPanel` → `useRoomSocket.sendChat` → WS `chat:send` → server persists + broadcasts `chat:message` |
| Permission change | `PermissionsPanel` → `useRoomSocket.setPermissions` → WS `permissions:set` → server updates Redis + `_conn_state` + broadcasts `permissions` |
| Audio/video | `Meet` → `useLiveKit` → LiveKit server (direct media flow, not through FastAPI) |
