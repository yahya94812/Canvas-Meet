> **Purpose:** Define the product vision, problem statement, users, requirements, scope, and success criteria. This document is the single source of truth for what is being built.

# 1 — Requirements

## 1.1 Vision

**Canvas-Meet** is a real-time collaboration platform that combines a shared whiteboard, live audio/video, and in-call messaging into a single live "room" session. The guiding philosophy is **ease of sharing ideas**: teaching, learning, brainstorming, and presenting should feel seamless and immediate.

## 1.2 Problem statement

Existing collaboration tools either focus on a whiteboard *or* video conferencing, rarely both, and almost never with fine-grained per-participant permission control. For educators, tutors, and small teams this means juggling two products (a drawing tool + a meeting tool) with no shared permission model. Canvas-Meet solves this by unifying canvas, audio/video, and chat behind a single invite link with admin-controlled per-user permissions.

## 1.3 Target users

| User | Role | Primary need |
|------|------|--------------|
| Educator / tutor | **Room admin** | Create a session, share a link, control who can draw / speak / chat |
| Student / teammate | **Participant** | Join via link, draw or watch, talk, and chat |
| Guest (not yet approved) | **Pending joiner** | Request access and wait for admin approval |

## 1.4 Functional requirements

### FR-1 — Authentication
- **FR-1.1** Users sign in with **Google OAuth 2.0** (authorization code flow).
- **FR-1.2** On success the backend issues a **JWT** (24 h session) stored client-side.
- **FR-1.3** The JWT is sent as a `Bearer` token on REST calls and as a `?token=` query param on the WebSocket.

### FR-2 — Room lifecycle
- **FR-2.1** An authenticated admin can **create a room** with a name.
- **FR-2.2** Creating a room returns a **JWT-encoded invite link** (7-day validity) the admin can share.
- **FR-2.3** A non-admin uses the invite link to **request to join**; the admin must **approve** the request before the joiner becomes a full participant.
- **FR-2.4** The admin is always an approved participant with full permissions.
- **FR-2.5** A room persists in Redis until the admin explicitly ends it; a brief disconnect/reload does **not** destroy the room.

### FR-3 — Shared whiteboard (canvas)
- **FR-3.1** The canvas is powered by the **Excalidraw** React component.
- **FR-3.2** Canvas edits are synced in **real time** over a single WebSocket per room using a delta protocol (only changed elements are sent).
- **FR-3.3** Late joiners receive the **full scene snapshot** on connect.
- **FR-3.4** The admin can **revoke / grant** a participant's canvas-edit permission; the change takes effect **immediately** (no reconnect).
- **FR-3.5** Live cursors of other participants are shown as an overlay.

### FR-4 — Live audio / video
- **FR-4.1** Audio and video are powered by **LiveKit**.
- **FR-4.2** On joining, the user's camera and mic are **auto-published** (subject to permissions and browser consent).
- **FR-4.3** The admin can **revoke / grant** audio and video permissions; revoked tracks are unpublished live.
- **FR-4.4** Screen sharing is supported.
- **FR-4.5** If the browser denies camera/mic permission, the connection stays live and the user can retry via the mic/cam buttons.

### FR-5 — Real-time messaging (chat)
- **FR-5.1** In-call chat flows over the same WebSocket; messages are persisted in Redis (last 500).
- **FR-5.2** Chat history is replayed to joiners on connect.
- **FR-5.3** The admin can disable a participant's chat permission.

### FR-6 — Permissions & administration
- **FR-6.1** The admin can toggle four permissions per participant: **canvas, audio, video, chat**.
- **FR-6.2** The admin can **approve / reject** pending join requests.
- **FR-6.3** The admin can **kick** a participant.
- **FR-6.4** Permission changes are enforced **live** on the hot path (no Redis round-trip per message, no reconnect).

## 1.5 Non-functional requirements

| ID | Requirement |
|----|-------------|
| NFR-1 | **Real-time feel**: canvas deltas and cursors must feel live (< 50 ms relay). Achieved via in-memory store + `broadcast_raw`. |
| NFR-2 | **Scalability of the hot path**: no Redis write per keystroke; Redis is a debounced backup only. |
| NFR-3 | **Multi-tab support**: the same user can join from multiple tabs/devices simultaneously. |
| NFR-4 | **Convergence**: all clients converge to the same canvas state via last-write-wins (version, then versionNonce). |
| NFR-5 | **Resilience**: the scene survives a server restart (Redis backup) and a client reload (room not deleted on empty). |
| NFR-6 | **Security**: JWT auth on every REST and WS call; invite links are JWTs with a `type: "invite"` claim. |

## 1.6 Out of scope (MVP)

- File sharing in chat.
- Chat export.
- Persistent user accounts / profiles beyond the OAuth identity.
- Recording of audio/video sessions.
- Mobile-native apps (the SPA is responsive but browser-based).

## 1.7 Success criteria

1. Two users in different browsers see each other's canvas strokes and cursors within a single frame (~16 ms).
2. A third user joining late sees the existing canvas immediately (SCENE_INIT).
3. An admin revoking a participant's canvas permission stops that participant from drawing within the next message.
4. Reloading the page does not destroy the room or lose the canvas.
5. Audio/video connects and the badge shows "AV: live" (or "AV: live (no cam/mic)" if permission is denied).

## 1.8 Technology summary

| Layer | Technology |
|-------|-----------|
| Canvas | Excalidraw 0.18 (React component) |
| Real-time transport | FastAPI WebSockets (canvas, chat, cursors, permissions) |
| Audio / video | LiveKit (livekit-client frontend, livekit-api backend) |
| Persistence | Redis (room/user state + debounced canvas backup) |
| Auth | Google OAuth 2.0 + JWT (python-jose) |
| Backend | FastAPI + uvicorn |
| Frontend | React 19 + Vite 8 |
