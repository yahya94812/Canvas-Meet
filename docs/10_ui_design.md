> **Purpose:** Define the visual design system including colors, typography, spacing, animations, accessibility, and reusable UI components.

# 10 — UI Design

## 10.1 Design tokens

All tokens are CSS custom properties defined in `frontend/src/index.css` under `:root`. Components reference them via `var(--name)`.

### Color

| Token | Value | Usage |
|-------|-------|-------|
| `--bg` | `#0f172a` | Dark surfaces (video tiles, spotlight) |
| `--bg-soft` | `#1e293b` | Secondary dark surfaces |
| `--panel` | `#ffffff` | Light panels, cards |
| `--panel-soft` | `#f8fafc` | Page background, soft fills |
| `--text` | `#0f172a` | Primary text |
| `--text-muted` | `#64748b` | Secondary text |
| `--border` | `#e2e8f0` | Hairline borders |
| `--accent` | `#6366f1` | Primary actions, active states (indigo) |
| `--accent-hover` | `#4f46e5` | Hover state of accent |
| `--accent-soft` | `#eef2ff` | Soft accent fills (active tab, perm toggle on) |
| `--danger` | `#ef4444` | Destructive actions (end call, kick) |
| `--danger-hover` | `#dc2626` | Hover state of danger |
| `--success` | `#22c55e` | "AV: live" badge |

### Shape & depth

| Token | Value |
|-------|-------|
| `--radius` | `12px` |
| `--shadow` | `0 10px 30px rgba(2,6,23,0.12)` |
| `--shadow-sm` | `0 1px 3px rgba(2,6,23,0.08)` |

### Typography

- **Font stack:** `"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- **Base size:** browser default (16 px).
- **Weights:** 400 (body), 600 (buttons/labels), 700 (headers/tabs), 800 (room name).
- **Sizes:** `0.72rem` (badges), `0.8rem` (hints), `0.85rem` (counts), `0.95rem` (inputs/buttons), `1.1rem` (icons), `2.5rem` (waiting emoji).

## 10.2 Reusable component classes

Defined in `index.css` and used across components:

| Class | Appearance |
|-------|------------|
| `.btn` | `padding: 0.7rem 1.25rem; border-radius: 10px; font-weight: 600` |
| `.btn-primary` | `background: var(--accent); color: #fff` |
| `.btn-ghost` | `background: transparent; border: 1px solid var(--border)` |
| `.btn-danger` | `background: var(--danger); color: #fff` |
| `.field` | `width: 100%; padding: 0.7rem 0.9rem; border: 1px solid var(--border); border-radius: 10px` |
| `.field:focus` | `border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft)` |
| `.modal-overlay` | `position: fixed; inset: 0; background: rgba(15,23,42,0.55)` |
| `.modal` | centered card with `--shadow`, close button |
| `.google-btn` | Google-branded sign-in button with the multi-color "G" SVG |
| `.close` | modal close (×) button |

## 10.3 Layout patterns

### Page (Meet)
- `height: 100vh; display: flex; flex-direction: column; background: #f1f5f9`.
- Top bar: `display: flex; justify-content: space-between; padding: 0.6rem 1rem; background: #fff; border-bottom`.
- Body: flex row — main area (flex 1) + sidebar (fixed width, collapsible).
- Call controls: centered row of circular buttons (`width: 44px; height: 44px; border-radius: 50%`).

### Sidebar
- Header (tab name + close), scrollable content, bottom tab strip.
- Tabs: `flex: 1; flex-direction: column; align-items: center; font-size: 0.7rem; font-weight: 600`. Active tab gets `border-top: 2px solid var(--accent)` + `background: var(--accent-soft)`.

### Video grid
- `display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem`.
- Each tile: `aspect-ratio: 4/3; border-radius: 10px; background: #0f172a`. Pinned tile gets `border: 2px solid var(--accent)`.

## 10.4 Animations & transitions

| Element | Transition |
|---------|------------|
| Buttons | `all 0.15s ease` (hover color/opacity) |
| Inputs | `border 0.15s ease, box-shadow 0.15s ease` (focus ring) |
| Remote cursors | `left 60ms linear, top 60ms linear` (smooth cursor drift) |

Animations are intentionally minimal — the real-time canvas and video provide the motion; the chrome stays calm.

## 10.5 Iconography

Icons are **emoji-based** for zero asset overhead:

| Emoji | Meaning |
|-------|---------|
| 🎨 | Canvas-Meet brand / room |
| 🎤 / 🔇 | Mic on / off |
| 📹 / 🎥 | Camera on / off |
| 🖥️ | Screen share |
| 👥 | Participant count |
| 💬 | Chat |
| ✏️ | Canvas permission |
| ⏳ | Waiting for approval |
| ▴ / ▾ | Pin / unpin video |
| ✕ | Remove / kick |

## 10.6 Accessibility

- Modal close buttons carry `aria-label="Close"`.
- Disabled controls use `cursor: not-allowed` + `opacity: 0.4–0.5`.
- Permission toggles have `title` tooltips describing the state ("Canvas: on/off").
- Color is never the sole indicator — every color-coded state has an icon and/or text label (e.g., the AV badge shows both a colored dot and a text label).
- Video tiles are double-clickable to pin and have a visible pin button for keyboard users.

## 10.7 Responsive notes

The current design targets desktop (the primary use case for a whiteboard + video call). The video grid is 2-column; on narrow viewports it would need to collapse to 1-column (future work). The sidebar is collapsible via the ☰ button.
