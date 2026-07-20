import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types/types";
import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/excalidraw/types/element/types";
import type { AppState } from "@excalidraw/excalidraw/types/types";

import "@excalidraw/excalidraw/index.css";

const WS_URL = import.meta.env?.VITE_WS_URL ?? "ws://localhost:8000/ws";

const SCENE_FLUSH_MS = 50; // trailing throttle for element deltas
const POINTER_THROTTLE_MS = 40; // ~25fps for cursor broadcast

// ---------------------------------------------------------------------------
// Reconciliation: merge an incoming delta into the local element array.
// Mirrors excalidraw-room's approach - last-write-wins by version, with a
// deterministic versionNonce tie-break so every client converges identically.
// ---------------------------------------------------------------------------
function shouldDiscardRemote(local: ExcalidrawElement, remote: ExcalidrawElement): boolean {
  if (local.version > remote.version) return true;
  if (local.version === remote.version) return local.versionNonce < remote.versionNonce;
  return false;
}

function reconcileElements(
  localElements: readonly ExcalidrawElement[],
  remoteElements: ExcalidrawElement[]
): ExcalidrawElement[] {
  const map = new Map<string, ExcalidrawElement>(localElements.map((el) => [el.id, el]));
  for (const remoteEl of remoteElements) {
    const localEl = map.get(remoteEl.id);
    if (!localEl || !shouldDiscardRemote(localEl, remoteEl)) {
      map.set(remoteEl.id, remoteEl);
    }
  }
  return Array.from(map.values());
}

type RemoteUser = {
  clientId: string;
  color: string;
  pointer: { x: number; y: number };
  username?: string;
};

type ServerMessage =
  | { type: "INIT"; clientId: string; color: string }
  | { type: "SCENE_INIT"; elements: ExcalidrawElement[] }
  | { type: "SCENE_UPDATE"; elements: ExcalidrawElement[]; senderId: string }
  | {
      type: "MOUSE_LOCATION";
      clientId: string;
      color: string;
      pointer: { x: number; y: number };
      username?: string;
    }
  | { type: "USER_LEFT"; clientId: string };

export default function LiveExcalidrawBoard() {
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Last version we've broadcast per element id -> used to diff onChange.
  const lastBroadcastVersion = useRef<Map<string, number>>(new Map());
  // Elements changed since the last flush, keyed by id (overwritten if the
  // same element changes again before the flush timer fires).
  const pendingDelta = useRef<Map<string, ExcalidrawElement>>(new Map());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ignore the onChange triggered by our own updateScene() call when
  // applying a remote delta, so we don't re-broadcast it as a local edit.
  const applyingRemoteUpdate = useRef(false);

  const lastPointerSentAt = useRef(0);

  const [connected, setConnected] = useState(false);
  const [myClientId, setMyClientId] = useState<string | null>(null);
  const [remoteUsers, setRemoteUsers] = useState<Record<string, RemoteUser>>({});
  const [appState, setAppState] = useState<{ scrollX: number; scrollY: number; zoom: number }>({
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
  });

  // --- WebSocket lifecycle -------------------------------------------------
  // Guarded against React 18 StrictMode's dev-only double
  // mount -> cleanup -> mount, which would otherwise close a socket
  // before it finishes connecting and log a spurious warning.
  useEffect(() => {
    let cancelled = false;
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!cancelled) setConnected(true);
    };
    ws.onclose = () => {
      if (!cancelled) setConnected(false);
    };
    ws.onerror = (err) => console.error("WebSocket error:", err);

    ws.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      const api = excalidrawAPIRef.current;

      switch (message.type) {
        case "INIT": {
          setMyClientId(message.clientId);
          break;
        }

        case "SCENE_INIT": {
          if (!api) break;
          applyingRemoteUpdate.current = true;
          const merged = reconcileElements(api.getSceneElements(), message.elements);
          api.updateScene({ elements: merged });
          for (const el of merged) lastBroadcastVersion.current.set(el.id, el.version);
          setTimeout(() => (applyingRemoteUpdate.current = false), 0);
          break;
        }

        case "SCENE_UPDATE": {
          if (!api) break;
          applyingRemoteUpdate.current = true;
          const merged = reconcileElements(api.getSceneElements(), message.elements);
          api.updateScene({ elements: merged });
          // Remote elements are now "known" -- don't re-send them just
          // because our local version map hadn't seen them before.
          for (const el of message.elements) {
            lastBroadcastVersion.current.set(el.id, el.version);
          }
          setTimeout(() => (applyingRemoteUpdate.current = false), 0);
          break;
        }

        case "MOUSE_LOCATION": {
          setRemoteUsers((prev) => ({
            ...prev,
            [message.clientId]: {
              clientId: message.clientId,
              color: message.color,
              pointer: message.pointer,
              username: message.username,
            },
          }));
          break;
        }

        case "USER_LEFT": {
          setRemoteUsers((prev) => {
            const next = { ...prev };
            delete next[message.clientId];
            return next;
          });
          break;
        }
      }
    };

    return () => {
      cancelled = true;
      // Only close if it's open/opening -- avoids the benign but noisy
      // "closed before connection established" warning under StrictMode.
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    };
  }, []);

  // --- Flush buffered element deltas ---------------------------------------
  const scheduleFlush = useCallback(() => {
    if (flushTimer.current) return; // already scheduled
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null;
      const ws = wsRef.current;
      if (pendingDelta.current.size === 0) return;

      const delta = Array.from(pendingDelta.current.values());
      pendingDelta.current.clear();

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "SCENE_UPDATE", elements: delta }));
      }
    }, SCENE_FLUSH_MS);
  }, []);

  // --- Local scene change handler: diff by version, buffer, throttle-send --
  const handleChange = useCallback(
    (elements: readonly NonDeletedExcalidrawElement[], state: AppState) => {
      setAppState((prev) =>
        prev.scrollX === state.scrollX &&
        prev.scrollY === state.scrollY &&
        prev.zoom === state.zoom.value
          ? prev
          : { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom.value }
      );

      if (applyingRemoteUpdate.current) return; // caused by our own remote apply

      const versions = lastBroadcastVersion.current;
      let changed = false;

      for (const el of elements) {
        const prevVersion = versions.get(el.id);
        if (prevVersion === undefined || prevVersion !== el.version) {
          versions.set(el.id, el.version);
          pendingDelta.current.set(el.id, el as ExcalidrawElement);
          changed = true;
        }
      }

      if (changed) scheduleFlush();
    },
    [scheduleFlush]
  );

  // --- Pointer sharing: separate channel, throttled, never touches scene --
  const handlePointerUpdate = useCallback((payload: { pointer: { x: number; y: number }; button: "up" | "down" }) => {
    const now = Date.now();
    if (now - lastPointerSentAt.current < POINTER_THROTTLE_MS) return;
    lastPointerSentAt.current = now;

    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(
      JSON.stringify({
        type: "MOUSE_LOCATION",
        pointer: payload.pointer,
        button: payload.button,
      })
    );
  }, []);

  // --- Convert remote pointers (scene coords) to screen coords for overlay --
  const cursors = useMemo(() => {
    return Object.values(remoteUsers).map((user) => {
      const screenX = (user.pointer.x + appState.scrollX) * appState.zoom;
      const screenY = (user.pointer.y + appState.scrollY) * appState.zoom;
      return { ...user, screenX, screenY };
    });
  }, [remoteUsers, appState]);

  // IMPORTANT: this must be a stable reference. Excalidraw's internal
  // effects key off this prop's identity -- an inline arrow function
  // here (a new function every render) causes those effects to re-fire
  // on every render, which was the source of the
  // "Maximum update depth exceeded" crash.
  const setExcalidrawAPI = useCallback((api: ExcalidrawImperativeAPI) => {
    excalidrawAPIRef.current = api;
  }, []);

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          top: 8,
          left: 8,
          zIndex: 10,
          padding: "4px 10px",
          borderRadius: 6,
          fontSize: 12,
          fontFamily: "sans-serif",
          background: connected ? "#dcfce7" : "#fee2e2",
          color: connected ? "#166534" : "#991b1b",
        }}
      >
        {connected ? `● live${myClientId ? ` (${myClientId.slice(0, 6)})` : ""}` : "○ disconnected"}
      </div>

      {/* Remote cursor overlays - pure CSS, never re-renders the canvas */}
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
      />
    </div>
  );
}