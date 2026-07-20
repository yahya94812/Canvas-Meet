import { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/types/element/types";

import "@excalidraw/excalidraw/index.css";

const WS_URL = import.meta.env?.VITE_WS_URL ?? "ws://localhost:8000/ws";

// Debounce so we don't spam the socket on every single pointer-move.
const BROADCAST_DEBOUNCE_MS = 80;

type ServerMessage =
  | { type: "update"; elements: ExcalidrawElement[] }
  | { type: "sync"; elements: ExcalidrawElement[] };

export default function LiveExcalidrawBoard() {
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Guards against the update-loop: when we apply a remote update via
  // updateScene(), Excalidraw's onChange fires again. We must not
  // re-broadcast that as if it were a local edit.
  const applyingRemoteUpdate = useRef(false);

  const [connected, setConnected] = useState(false);

  // --- WebSocket lifecycle -------------------------------------------------
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);
    ws.onerror = (err) => console.error("WebSocket error:", err);

    ws.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.type === "update" || message.type === "sync") {
        const api = excalidrawAPIRef.current;
        if (!api) return;

        applyingRemoteUpdate.current = true;
        api.updateScene({ elements: message.elements });
        // Release the guard on next tick, after onChange has fired.
        setTimeout(() => {
          applyingRemoteUpdate.current = false;
        }, 0);
      }
    };

    return () => {
      ws.close();
    };
  }, []);

  // --- Local change handler -------------------------------------------------
  const handleChange = useCallback((elements: readonly ExcalidrawElement[]) => {
    if (applyingRemoteUpdate.current) {
      // This onChange was caused by a remote update we just applied,
      // not by the local user. Skip broadcasting it back.
      return;
    }

    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    debounceTimer.current = setTimeout(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      ws.send(
        JSON.stringify({
          type: "update",
          elements: elements.map((el) => ({ ...el })),
        })
      );
    }, BROADCAST_DEBOUNCE_MS);
  }, []);

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative" }}>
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
        {connected ? "● live" : "○ disconnected"}
      </div>

      <Excalidraw
        excalidrawAPI={(api) => (excalidrawAPIRef.current = api)}
        onChange={handleChange}
      />
    </div>
  );
}