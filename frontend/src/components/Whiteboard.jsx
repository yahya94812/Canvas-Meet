import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";

/**
 * Whiteboard — wraps Excalidraw and syncs the canvas over the room WebSocket
 * using the excalidraw-room protocol (fast, low-bandwidth).
 *
 * Sync strategy:
 *   - On every local edit, diff by element id+version, buffer the CHANGED
 *     elements, and flush them as a `SCENE_UPDATE` delta on a ~50ms throttle.
 *     The server relays the delta to others immediately (no Redis write).
 *   - On receiving a remote `SCENE_UPDATE`, reconcile by last-write-wins
 *     (version, then versionNonce) so every client converges identically.
 *   - On receiving a `SCENE_INIT` (full snapshot for late joiners), merge it
 *     in with the same LWW rule (don't blindly overwrite local edits).
 *   - Live cursors are relayed via `MOUSE_LOCATION` on a separate throttled
 *     channel and rendered as a pure-CSS overlay (never re-renders the canvas).
 *
 * Props:
 *   canvasState   — { elements: [...] } full snapshot from the server (SCENE_INIT)
 *   canvasDiff    — { elements: [...], by } incremental delta (SCENE_UPDATE)
 *   remoteCursors — { clientId: { color, pointer, username } } live cursors
 *   appState      — { scrollX, scrollY, zoom } tracked locally for cursor projection
 *   onCanvasDiff  — (changedElements) => void  send only the changed elements
 *   onPointer     — (pointer, button) => void  relay local cursor
 *   canEdit       — whether the current user has canvas-edit permission
 */

// ---------------------------------------------------------------------------
// Reconciliation: merge an incoming delta into the local element array.
// Last-write-wins by version, with a deterministic versionNonce tie-break so
// every client converges identically (mirrors the server's rule).
// Optimized for the common case of small deltas (1-2 changed elements): we
// index the local array once and splice in changes rather than rebuilding a
// full Map + array on every frame.
// ---------------------------------------------------------------------------
function shouldDiscardRemote(local, remote) {
  if (local.version > remote.version) return true;
  if (local.version === remote.version) return local.versionNonce < remote.versionNonce;
  return false;
}

function reconcileElements(localElements, remoteElements) {
  if (remoteElements.length === 0) return localElements;
  // Fast path: build an id->index map of the local array once.
  const indexById = new Map();
  for (let i = 0; i < localElements.length; i++) indexById.set(localElements[i].id, i);

  let changed = false;
  let result = localElements;
  for (const remoteEl of remoteElements) {
    const idx = indexById.get(remoteEl.id);
    if (idx === undefined) {
      // New element — append.
      if (!changed) { result = localElements.slice(); changed = true; }
      result.push(remoteEl);
      indexById.set(remoteEl.id, result.length - 1);
    } else {
      const localEl = result[idx];
      if (!shouldDiscardRemote(localEl, remoteEl)) {
        if (!changed) { result = localElements.slice(); changed = true; }
        result[idx] = remoteEl;
      }
    }
  }
  return result;
}

const SCENE_FLUSH_MS = 16; // ~60fps trailing throttle for element deltas (real-time)
const POINTER_THROTTLE_MS = 16; // ~60fps for cursor broadcast (smooth)

export default function Whiteboard({
  canvasState,
  canvasDiff,
  remoteCursors = {},
  onCanvasDiff,
  onPointer,
  canEdit,
}) {
  const excalidrawRef = useRef(null);
  const [ready, setReady] = useState(false);

  // Ignore the onChange triggered by our own updateScene() when applying a
  // remote delta, so we don't re-broadcast it as a local edit.
  const applyingRemote = useRef(false);

  // Last version we've broadcast per element id -> used to diff onChange.
  const lastBroadcastVersion = useRef(new Map());
  // Elements changed since the last flush, keyed by id (overwritten if the
  // same element changes again before the flush timer fires).
  const pendingDelta = useRef(new Map());
  const flushTimer = useRef(null);

  const lastPointerSentAt = useRef(0);

  // Track scroll/zoom locally so we can project remote cursors to screen.
  const [view, setView] = useState({ scrollX: 0, scrollY: 0, zoom: 1 });

  // --- Apply a FULL remote snapshot (SCENE_INIT, sent on join) -------------
  useEffect(() => {
    if (!ready || !canvasState || !excalidrawRef.current) return;
    const api = excalidrawRef.current;
    applyingRemote.current = true;
    try {
      const merged = reconcileElements(api.getSceneElements(), canvasState.elements || []);
      api.updateScene({ elements: merged });
      for (const el of merged) lastBroadcastVersion.current.set(el.id, el.version);
    } finally {
      // Reset synchronously — Excalidraw fires onChange during updateScene,
      // so by the time we get here the remote-triggered change has already
      // been seen and ignored. A setTimeout(0) here would delay local edits
      // by a full tick and make drawing feel laggy.
      applyingRemote.current = false;
    }
  }, [canvasState, ready]);

  // --- Apply an INCREMENTAL remote delta (SCENE_UPDATE) -------------------
  useEffect(() => {
    if (!ready || !canvasDiff || !excalidrawRef.current) return;
    const api = excalidrawRef.current;
    applyingRemote.current = true;
    try {
      const remote = canvasDiff.elements || [];
      const merged = reconcileElements(api.getSceneElements(), remote);
      api.updateScene({ elements: merged });
      // Remote elements are now "known" — don't re-send them just because our
      // local version map hadn't seen them before.
      for (const el of remote) lastBroadcastVersion.current.set(el.id, el.version);
    } finally {
      applyingRemote.current = false;
    }
  }, [canvasDiff, ready]);

  // --- Flush buffered element deltas --------------------------------------
  const scheduleFlush = useCallback(() => {
    if (flushTimer.current) return; // already scheduled
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null;
      if (pendingDelta.current.size === 0) return;
      const delta = Array.from(pendingDelta.current.values());
      pendingDelta.current.clear();
      onCanvasDiff?.(delta);
    }, SCENE_FLUSH_MS);
  }, [onCanvasDiff]);

  // --- Local scene change handler: diff by version, buffer, throttle-send -
  const handleChange = useCallback(
    (elements, appState) => {
      // Track scroll/zoom for cursor projection (cheap state, only updates on change).
      setView((prev) =>
        prev.scrollX === appState.scrollX &&
        prev.scrollY === appState.scrollY &&
        prev.zoom === appState.zoom.value
          ? prev
          : { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom.value }
      );

      if (applyingRemote.current) return; // caused by our own remote apply
      if (!canEdit) return;

      const versions = lastBroadcastVersion.current;
      let changed = false;
      for (const el of elements) {
        const prevVersion = versions.get(el.id);
        if (prevVersion === undefined || prevVersion !== el.version) {
          versions.set(el.id, el.version);
          pendingDelta.current.set(el.id, el);
          changed = true;
        }
      }
      if (changed) scheduleFlush();
    },
    [canEdit, scheduleFlush]
  );

  // --- Pointer sharing: separate channel, throttled, never touches scene --
  const handlePointerUpdate = useCallback(
    (payload) => {
      const now = Date.now();
      if (now - lastPointerSentAt.current < POINTER_THROTTLE_MS) return;
      lastPointerSentAt.current = now;
      onPointer?.(payload.pointer, payload.button);
    },
    [onPointer]
  );

  // --- Project remote cursors (scene coords) to screen coords for overlay --
  const cursors = useMemo(() => {
    return Object.values(remoteCursors).map((user) => {
      const screenX = (user.pointer.x + view.scrollX) * view.zoom;
      const screenY = (user.pointer.y + view.scrollY) * view.zoom;
      return { ...user, screenX, screenY };
    });
  }, [remoteCursors, view]);

  // IMPORTANT: stable reference. Excalidraw's internal effects key off this
  // prop's identity — an inline arrow function here re-fires them every render.
  const setExcalidrawAPI = useCallback((api) => {
    excalidrawRef.current = api;
    setReady(true);
  }, []);

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      {!canEdit && (
        <div
          style={{
            position: "absolute",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(15,23,42,0.85)",
            color: "#fff",
            padding: "0.4rem 0.9rem",
            borderRadius: 8,
            fontSize: "0.8rem",
            zIndex: 5,
          }}
        >
          Canvas editing is disabled for you
        </div>
      )}

      {/* Remote cursor overlays — pure CSS, never re-renders the canvas */}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 5 }}>
        {cursors.map((c) => (
          <div
            key={c.clientId}
            style={{
              position: "absolute",
              left: c.screenX,
              top: c.screenY,
              transform: "translate(-2px, -2px)",
              transition: "left 60ms linear, top 60ms linear",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill={c.color}>
              <path d="M2 2 L2 16 L6 12.5 L9 18 L11 17 L8 11.5 L14 11.5 Z" />
            </svg>
            <span
              style={{
                position: "absolute",
                left: 14,
                top: 14,
                background: c.color,
                color: "#fff",
                fontSize: 11,
                padding: "1px 6px",
                borderRadius: 4,
                whiteSpace: "nowrap",
                fontFamily: "sans-serif",
              }}
            >
              {c.username ?? c.clientId.slice(0, 6)}
            </span>
          </div>
        ))}
      </div>

      <Excalidraw
        excalidrawAPI={setExcalidrawAPI}
        onChange={handleChange}
        onPointerUpdate={handlePointerUpdate}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            export: { saveFileToDisk: false },
            toggleTheme: true,
          },
          tools: { image: false },
        }}
        viewModeEnabled={!canEdit}
      />
    </div>
  );
}
