> **Purpose:** Store reusable AI prompts for development, code generation, debugging, testing, documentation, refactoring, and design assistance.

# 14 — Reusable AI Prompts

A collection of prompts that proved useful while building and maintaining Canvas-Meet. Each prompt is self-contained and states the expected output format.

## 14.1 Feature implementation

### Add a new WebSocket message type
```
I want to add a new WebSocket message type "{TYPE}" to Canvas-Meet.
Client sends: { "type": "{TYPE}", "payload": { ... } }.
Server should: {describe behavior, e.g. "broadcast X to all other clients in the room"}.

Update:
1. backend/app/routes/ws.py — add a handler branch in the message loop.
2. backend/app/routes/ws.py — update the protocol docstring at the top.
3. frontend/src/hooks/useRoomSocket.js — add a case in the onmessage switch + a sender helper.
4. docs/5_api_design.md — add the new type to the client→server and server→client tables.

Enforce permissions via the shared _conn_state registry (read with _get_conn_state).
Use broadcast_raw for hot paths. Return the exact diffs.
```

### Add a new REST endpoint
```
Add a {METHOD} {PATH} endpoint to Canvas-Meet that {purpose}.
- Auth: Bearer (use get_current_user dependency).
- Body: {describe Pydantic model}.
- Response: {describe model}.
- Errors: {list status codes}.

Create the route in backend/app/routes/{file}.py, add any needed db.py function,
add the Pydantic model to schemas.py, and update docs/5_api_design.md.
Return the exact file diffs.
```

## 14.2 Debugging

### WebSocket not relaying messages
```
In Canvas-Meet, a {TYPE} message sent by the client is not reaching other clients.
Debug steps:
1. Check ws.py: is the message type handled? Is broadcast_raw called with exclude=client_id?
2. Check ws_manager.broadcast_raw: is the recipient's client_id correctly excluded?
3. Check the client: is ws.readyState === 1 (numeric, NOT WebSocket.OPEN which can be undefined)?
4. Check useRoomSocket.js: is the onmessage switch handling the response type?
5. Check that the sender's permission (from _get_conn_state) allows the action.

Read the relevant files and report the root cause + the minimal fix.
```

### LiveKit AV not working
```
In Canvas-Meet, the AV badge shows "{STATE}" instead of "AV: live".
Debug steps:
1. Check useLiveKit.js: is ConnectionState compared as a STRING ("connected") not a number?
2. Check Meet.jsx AvcStatus: does it handle all states (connecting, connected, reconnecting, signalReconnecting)?
3. Is the LiveKit token fetched only after isApproved? (Meet.jsx gates getLiveKitToken on isApproved)
4. If camera/mic denied: is publishWarning set (non-fatal) rather than error (fatal)?
5. StrictMode: does the cleanup avoid resetting connectionState (which races the second mount)?

Read the relevant files and report the root cause + the minimal fix.
```

### Permission change not taking effect
```
In Canvas-Meet, an admin revoked {PERMISSION} for a participant but they can still {ACTION}.
Debug steps:
1. Check ws.py permissions:set handler: does it update _conn_state for the target (not just Redis)?
2. Check the hot path: does it read perms from _get_conn_state (not a stale local variable)?
3. Check the frontend: does useRoomSocket handle the "permissions" broadcast and update participants?

Read the relevant files and report the root cause + the minimal fix.
```

## 14.3 Performance

### Optimize the canvas hot path
```
Canvas-Meet's canvas sync feels laggy with {N} users. Optimize the hot path:
1. Backend: ensure SCENE_UPDATE uses broadcast_raw (serialize once) and does NOT write Redis per message.
2. Backend: ensure the hot path reads permissions from the in-memory _conn_state, not Redis.
3. Frontend: ensure Whiteboard.jsx reconcileElements uses an index-map + splice (O(n+m)), not a full rebuild.
4. Frontend: ensure SCENE_FLUSH_MS and POINTER_THROTTLE_MS are ~16ms (60fps).
5. Frontend: ensure applyingRemote resets synchronously in finally (no setTimeout(0)).

Read the files, identify any remaining bottleneck, and return the minimal fix.
```

## 14.4 Testing

### Add an E2E WS test scenario
```
Add a new scenario to backend/tmp/test_sync.py that verifies {BEHAVIOR}.
The test simulates two users (admin + guest) via WebSocket.
Pattern to follow (from existing tests):
  - ws_connect(room_id, token) to connect + drain initial burst
  - send a message with ws.send(json.dumps({type, payload}))
  - await asyncio.wait_for(ws.recv(), timeout=...) to read the response
  - assert on the message type/payload
  - clean up with db.delete_room at the end

Add the scenario as a new async function test_{name}(admin_token, ...) and call it from main().
Return the exact code to add.
```

## 14.5 Documentation

### Document a new feature
```
I just added {FEATURE} to Canvas-Meet. Update the docs:
1. 1_requirements.md — add a functional requirement (FR-X.Y).
2. 2_agile.md — mark the item as ✅ Done in the relevant phase.
3. 5_api_design.md — add the endpoint/message type if API-facing.
4. 8_backend_implementation.md or 9_frontend_implementation.md — add the module/decision.
5. 11_testing.md — add a manual verification checklist item.

Return the exact diffs for each file.
```

## 14.6 Refactoring

### Find and remove dead code
```
Audit the Canvas-Meet {frontend|backend} for dead code:
1. List all exported functions/components/models.
2. For each, search every other file for imports/usages (read files directly, don't rely on grep with regex alternation).
3. Report each as USED (list files) or UNUSED.
4. For UNUSED items, confirm they're not part of the public API surface (e.g., REST endpoints may be unused by the frontend but still valid).
5. Return the list of safe-to-remove items.

Do NOT remove anything — just report. I will remove them myself.
```

## 14.7 Design

### Add a new UI component
```
Add a {NAME} component to Canvas-Meet's frontend at frontend/src/components/{NAME}.jsx.
Purpose: {describe}.
Props: {list}.
Use the design tokens from index.css (var(--accent), var(--border), etc.).
Follow the existing component style: default export, inline styles for layout,
className-based styling for buttons/inputs (.btn, .btn-primary, .field).

Return the full file content.
```

## 14.8 General tips

- **Always read the relevant files before editing** — don't assume the current state.
- **Use numeric `ws.readyState`** (1 = OPEN), never `WebSocket.OPEN`.
- **LiveKit `ConnectionState` is a string enum** — compare against `"connected"`, not `3`.
- **StrictMode double-mounts effects** — guard async state updates with a `cancelled` flag.
- **The in-memory store is the source of truth**; Redis is a debounced backup only.
- **`_conn_state` is the live permission registry** — admin handlers must update it, not just Redis.
- **`grep_search` with regex alternation (`a|b`) can return empty** — prefer reading files directly or searching one term at a time with `isRegexp=false`.
