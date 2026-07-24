> **Purpose:** Design the user experience, including user flows, wireframes, navigation, screen layouts, and interaction patterns before implementation.

# 3_ux_design

# 1. Home Page (/ landing page)

## Popups (3 Types)

**1. Auth Popup**
- Shown when login is required
- Contains a "Continue with Google" button
- On success, closes and resumes whatever action triggered it

**2. Join Room Popup**
- Shown when the user clicks "Join Room" (and is already logged in, or has just logged in)
- Contains:
  - A field/placeholder to enter the **Joining URL**
  - A "Join" action to proceed into the room using that URL

**3. Create Room Popup**
- Shown when the user clicks "Create Room" (and is already logged in, or has just logged in)
- Contains:
  - A text field with placeholder "Enter room name"
  - A **"Generate Link"** button — generates a shareable joining link/URL for the room
  - A **"Join"** button — when clicked, redirects the user directly into the room using the generated link

---

## Home Screen Layout

### Header
- **Left side:** "Join Room" and "Create Room" buttons
- **Right side:** "Login" button (becomes "Logout" after authentication, with the logged-in user's email shown below it)

### Content

**Row 1**
- Left: Introduction / hero text
- Right: Demo video placeholder

**Row 2**
- Left: "Join Room" button
- Right: Supporting content/instructions related to joining a room

**Row 3**
- Left: Description of the "Create Room" process
- Right: "Create Room" button

---

## Authentication Flow (Login button in header)
1. Clicking "Login" opens the **Auth Popup**
2. On successful Google login → user redirected back to home screen
3. Header updates:
   - "Logout" button replaces "Login"
   - User's email displayed below the Logout button

---

## Join Room Flow (header or content — identical behavior)

**If NOT logged in:**
1. **Auth Popup** appears
2. User completes "Continue with Google"
3. On success → redirected to home screen
4. System remembers original intent = "Join Room"
5. **Join Room Popup** automatically appears
6. User enters the Joining URL → clicks Join → enters the room

**If already logged in:**
1. **Join Room Popup** appears directly
2. User enters the Joining URL → clicks Join → enters the room

---

## Create Room Flow (header or content — identical behavior)

**If NOT logged in:**
1. **Auth Popup** appears
2. User completes "Continue with Google"
3. On success → redirected to home screen
4. System remembers original intent = "Create Room"
5. **Create Room Popup** automatically appears
6. User enters a room name → clicks "Generate Link" (link is created/shared) → clicks "Join" → redirected into the newly created room

**If already logged in:**
1. **Create Room Popup** appears directly
2. Same steps: enter room name → Generate Link → Join → redirected into the room

---

## Direct Join-Link Flow (user arrives via a shared joining URL)

**If already logged in:**
1. Joining URL is auto-filled (equivalent to the Join Room Popup being pre-filled)
2. "Join" is automatically triggered — no manual click needed

**If NOT logged in:**
1. **Auth Popup** appears first
2. After successful Google login, the Joining URL auto-fills
3. "Join" is automatically triggered — no manual click needed
   *(since the user arrived via a join link, intent is inferred and manual URL entry is skipped)*

---

## Key Consistency Rules
- Join Room and Create Room buttons behave identically whether clicked from the **header** or the **content section**
- After any login interruption (Auth Popup), the UI resumes the user's original intended action — showing the Join Room Popup or Create Room Popup automatically — rather than leaving the user stranded on the home screen
- Manual join (button → Join Room Popup → enter URL) and direct-link join (arriving via shared URL) both work, with direct-link join simply skipping the manual URL entry step


---

# Meet Page (/meet)

    1. shared whiteboard canvas (for drawing + writing)
    2. live audio + live video;
    3. real time messaging
    4. admin controls permissions of who can have editing canvas, audio, video and messaging rights 

# Meet Page (/meet)

## Overall Layout
- Full-screen call interface divided into two main areas:
  - **Left/main area:** Shared whiteboard canvas + call controls
  - **Right sidebar:** Single tabbed panel (Video / Chat / Permissions)

---

## Top Bar
- Room name on the left
- Participant count on the right
- Admin badge shown next to participant count, visible only if the current user is admin

---

## Main Area (Left)

**Whiteboard canvas**
- Occupies the primary, largest space on the page
- Uses ready-made react whiteboard **component** : Excalidraw
- All participants with canvas-edit permission can draw/write here in real time

**Spotlight video (when a tile is expanded)**
- When a participant's video tile is expanded (see Video tab below), it appears as a larger spotlight view above or alongside the canvas
- Shows the participant's name label and a minimize icon to return it to the grid
- Active speaker can auto-spotlight; manual pin by any user overrides auto-switching

**Call controls bar**
- Fixed at the bottom of the main area, always visible
- Icons: mute/unmute mic, camera on/off, screen share, end call (end call visually distinct — red/danger styled)

---

## Right Sidebar (Tabbed Panel)

**Structure**
- One panel, fixed position, with a tab strip at the bottom (icon + label per tab)
- Tabs: **Video**, **Chat**, **Permissions** (Permissions tab admin-only)
- Only one tab's content shows at a time; active tab is visually highlighted (accent color + top border indicator)
- Panel header is consistent across tabs: tab title on the left, close (X) button on the right
- Closing the panel (X) hides the sidebar entirely, giving the whiteboard canvas full width

**Tab 1 — Video**
- Header: "Participants"
- Grid of participant video tiles (thumbnail size)
- Hovering a tile reveals an expand icon; clicking it (or double-clicking the tile) promotes that participant to the spotlight view in the main area
- Spotlighted tile shows a minimize icon to return it to the grid

**Tab 2 — Chat**
- Header: "In-call messages"
- Empty state: illustration + "No chat messages yet" text, centered
- Populated state: scrollable message list, most recent at the bottom
- Message input field pinned to the bottom of the panel with a send icon

**Tab 3 — Permissions** *(visible only to admin)*
- Header: "Permissions"
- List of participants, each row showing:
  - Avatar (initials) + name
  - Individual toggle icons: canvas edit, audio, video, chat — accent-colored when granted, muted/slashed icon when revoked
  - Remove-user icon at the end of the row
- Admin can grant/revoke any permission per participant independently, or remove them from the call

---

## Access & Behavior Rules
- **Non-admin participants:** see only the Chat and Video tabs; Permissions tab is not rendered
- **Admin participants:** see all three tabs, including Permissions
- Switching tabs swaps panel content in place — panel size and position stay fixed
- Permission changes made by admin apply in real time to the affected participant (e.g., revoking canvas-edit immediately disables their drawing tools)
- Canvas, audio, video, and chat access for each participant is governed by the permission state set here — a participant without a given permission has that control disabled/hidden in the main UI (e.g., no mic icon interaction if audio is revoked)