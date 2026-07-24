> **Purpose:** Plan the project into milestones, iterations, backlog items, priorities, and sprint goals. Update this throughout development.

# 2 — Agile Plan

## 2.1 Methodology

The project follows a lightweight, milestone-driven agile process. Work is grouped into three phases that ship incrementally — each phase is independently usable and demoable. This document tracks what was planned, what shipped, and what remains in the backlog.

## 2.2 Phase 1 — Foundation (shipped)

**Goal:** A user can authenticate, create a room, share a link, and draw together on a shared canvas.

| Item | Status |
|------|--------|
| Google OAuth login (authorization code flow) | ✅ Done |
| JWT session issuance + `Bearer` auth on REST | ✅ Done |
| Create room (admin) with name | ✅ Done |
| JWT-encoded invite link generation (7-day) | ✅ Done |
| Join room via invite link (request → admin approval) | ✅ Done |
| Shared Excalidraw canvas synced over WebSocket | ✅ Done |
| Delta-based canvas sync (SCENE_UPDATE) | ✅ Done |
| Late-joiner full snapshot (SCENE_INIT) | ✅ Done |
| Live cursor overlay (MOUSE_LOCATION) | ✅ Done |
| Redis persistence of room/user state | ✅ Done |

## 2.3 Phase 2 — Real-time media & chat (shipped)

**Goal:** A room has live audio/video and in-call messaging, with admin permission control.

| Item | Status |
|------|--------|
| LiveKit token issuance endpoint | ✅ Done |
| LiveKit room connect + auto-publish camera/mic | ✅ Done |
| Video grid (local + remote tiles) | ✅ Done |
| Screen sharing | ✅ Done |
| In-call chat over WebSocket, persisted in Redis | ✅ Done |
| Chat history replay on join | ✅ Done |
| Admin permissions panel (canvas/audio/video/chat toggles) | ✅ Done |
| Live permission enforcement (no reconnect) | ✅ Done |
| Approve / reject pending join requests | ✅ Done |
| Kick a participant | ✅ Done |

## 2.4 Phase 3 — Hardening & performance (shipped)

**Goal:** Real-time feel, multi-tab support, and resilience.

| Item | Status |
|------|--------|
| In-memory canonical scene store (LWW merge) | ✅ Done |
| Debounced Redis backup (2 s flush loop) | ✅ Done |
| `broadcast_raw` (serialize once, send to all) | ✅ Done |
| Participant permission cache on the hot path | ✅ Done |
| Multi-tab support (ConnectionManager keyed by client_id) | ✅ Done |
| Room not deleted on empty (survives reload) | ✅ Done |
| E2E test suite (21 scenarios) | ✅ Done |

## 2.5 Backlog (not started)

These items are explicitly out of the current MVP scope (see `1_requirements.md` §1.6) but are tracked here for future iterations:

| Priority | Item | Notes |
|----------|------|-------|
| Low | File sharing in chat | Requires object storage (S3/R2) + upload endpoint |
| Low | Chat export | Download transcript as `.txt` / `.json` |
| Low | Session recording | LiveKit supports recording; needs a recorder service |
| Medium | Persistent user profiles | Beyond OAuth identity (avatars, display name) |
| Medium | Room expiration / TTL | Auto-delete rooms idle for N hours |
| Medium | Mobile responsive polish | Layout audit on small viewports |
| Low | Admin "end room" button | Explicit `delete_room` (function exists, not wired to UI) |

## 2.6 Definition of done

A feature is "done" when:
1. It works end-to-end in two real browsers.
2. The E2E test (`backend/tmp/test_sync.py`) still passes.
3. The frontend builds (`npm run build`) without errors.
4. The backend imports cleanly (`python -c "from main import app"`).
5. Relevant docs in `/docs` are updated.

## 2.7 Sprint cadence

This was a solo, continuous build rather than fixed-length sprints. The three phases above represent the natural milestone boundaries. If the project moves to a team, a 1–2 week sprint cadence with the backlog above is recommended.
