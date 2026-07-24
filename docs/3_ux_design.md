> **Purpose:** Design the user experience, including user flows, wireframes, navigation, screen layouts, and interaction patterns before implementation.

# 3 — UX Design

## 3.1 Overview

Canvas-Meet has three screens and a small set of modal popups. The experience is intentionally minimal: a landing page, a callback handler, and the room itself. All real-time interaction happens inside the room.

## 3.2 Information architecture

```
/ (Home)            ── landing: create / join a room, login/logout
/auth/callback      ── Google OAuth redirect target (invisible to user)
/join?token=...     ── deep link into a room (auto-joins)
/meet/:roomId       ── the live room (protected route)
```

## 3.3 Home page (`/`)

### Layout

```
┌─────────────────────────────────────────────┐
│ [Join Room] [Create Room]      [Login/Logout]│
├─────────────────────────────────────────────┤
│  Hero text: "Share ideas in real time"       │
│  + demo video placeholder                    │
├─────────────────────────────────────────────┤
│  [Join Room]   ←→   join instructions        │
├─────────────────────────────────────────────┤
│  create description   ←→   [Create Room]     │
└─────────────────────────────────────────────┘
```

- **Header left:** "Join Room" and "Create Room" buttons.
- **Header right:** "Login" button (becomes "Logout" + user email after auth).
- **Content rows** pair a call-to-action with a short explanation.

### Popups (3 types)

| Popup | Trigger | Contents |
|-------|---------|----------|
| **Auth Popup** | Any action requiring login when not authenticated | "Continue with Google" button; resumes the original action after login |
| **Join Room Popup** | "Join Room" click (when authenticated) | A field to paste the invite link; "Join" button |
| **Create Room Popup** | "Create Room" click (when authenticated) | Room-name field → "Generate Link" → shows invite link + "Copy link" + "Join" |

### Intent resume

If a user triggers an action while logged out, the **intent** ("join" or "create") is remembered (OAuth `state` param + `localStorage`). After Google redirects back, the correct popup re-opens automatically.

## 3.4 Authentication flow

```mermaid
sequenceDiagram
    participant U as User
    participant H as Home
    participant G as Google
    participant B as Backend
    U->>H: Click "Create Room" (logged out)
    H->>G: Redirect to Google consent (state="create")
    G->>H: Redirect to /auth/callback?code=...&state=create
    H->>B: POST /auth/google {code}
    B->>G: Exchange code → access token
    B->>G: Fetch userinfo
    B->>H: { access_token, user }
    H->>H: Store token + resume intent → open Create Room popup
```

## 3.5 Join flows

### Manual join (popup)
1. User clicks "Join Room" → popup appears.
2. User pastes the invite link → clicks "Join".
3. Frontend extracts the token, calls `POST /rooms/join-request`, then navigates to `/meet/:roomId`.

### Direct join-link flow (`/join?token=...`)
1. User opens a shared link.
2. If logged in: auto-join immediately.
3. If logged out: Auth Popup → after login, auto-join resumes.

### Waiting for approval
- A non-admin who just requested to join sees a **"Waiting for approval"** screen with a ⏳ icon and a "Leave waiting room" button.
- Once the admin approves, the user enters the room automatically (no manual refresh).

## 3.6 Room screen (`/meet/:roomId`)

### Layout

```
┌──────────────────────────────────────────────┐
│ 🎨 Room Name   [AV: live] [👥 N] [Admin] [☰]  │  ← top bar
├────────────────────────────────┬─────────────┤
│                                │  Sidebar     │
│   [Spotlight video if pinned]   │  (video /    │
│                                │   chat /     │
│        Whiteboard (Excalidraw)  │   perms)     │
│                                │              │
│                                │              │
│  [🎤][📹][🖥️]      [End call]  │  [tabs]      │
└────────────────────────────────┴─────────────┘
```

- **Top bar:** room name, AV status badge, participant count, admin badge, sidebar toggle.
- **Main area:** optional pinned spotlight video, the whiteboard, and call controls.
- **Sidebar:** tabbed — Video / Chat / Permissions (admin only).
- **Call controls:** mic toggle, camera toggle, screen-share toggle, end call.

### AV status badge states

| State | Label | Color |
|-------|-------|-------|
| Disconnected | `AV: off` | muted |
| Connecting / signalReconnecting | `AV: connecting…` | amber |
| Connected | `AV: live` | green |
| Connected, no cam/mic permission | `AV: live (no cam/mic)` | amber |
| Reconnecting | `AV: reconnecting…` | amber |
| Error | `AV: error` | red |

### Interaction patterns

- **Canvas:** draw with Excalidraw tools; remote cursors appear as colored arrows with a name label.
- **Canvas disabled:** a banner reads "Canvas editing is disabled for you" and Excalidraw is in view-only mode.
- **Video tile:** double-click to pin to the spotlight; click the ▴/▾ button to toggle pin.
- **Chat:** press Enter to send; disabled state shows "Chat is disabled for you".
- **Permissions (admin):** toggle icons per participant (✏️ 🎤 📹 💬); ✕ removes a participant.

## 3.7 Error & empty states

| Scenario | Treatment |
|----------|-----------|
| Room not found / fetch error | Centered error message + "Back home" button |
| Room still loading | "Loading room…" centered |
| Kicked | Alert "You were removed from the room." → redirect home |
| No chat messages | Centered 💬 + "No chat messages yet" |
| No video participants | Empty grid (tiles render as avatars) |

## 3.8 Accessibility notes

- Modal close buttons have `aria-label="Close"`.
- Disabled controls use `cursor: not-allowed` + reduced opacity.
- Video tiles are keyboard-focusable pin buttons with `title` tooltips.
- Color is never the sole indicator (icons + text labels accompany permissions toggles).
