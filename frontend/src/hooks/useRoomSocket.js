import { useEffect, useRef, useState, useCallback } from "react";
import { roomWsUrl } from "../api.js";

/**
 * useRoomSocket — manages the WebSocket connection to a room and exposes
 * the latest participants, messages, canvas scene/deltas, remote cursors,
 * and permission updates, plus helpers to send canvas updates, chat
 * messages, and admin actions.
 *
 * Canvas sync protocol (mirrors excalidraw-room):
 *   - SCENE_UPDATE: only CHANGED elements, broadcast to others immediately.
 *   - SCENE_INIT: full snapshot for late joiners (from the server's store).
 *   - MOUSE_LOCATION: live cursor relay (never touches the scene).
 */
export function useRoomSocket(roomId, token, currentUserEmail) {
  const [participants, setParticipants] = useState([]);
  const [messages, setMessages] = useState([]);
  const [canvasState, setCanvasState] = useState(null);   // full snapshot (SCENE_INIT)
  const [canvasDiff, setCanvasDiff] = useState(null);       // incremental delta (SCENE_UPDATE)
  const [remoteCursors, setRemoteCursors] = useState({});  // clientId -> { color, pointer, username }
  const [myClientId, setMyClientId] = useState(null);
  const [myColor, setMyColor] = useState(null);
  const [joinRequests, setJoinRequests] = useState([]);
  const [kicked, setKicked] = useState(false);
  const [pending, setPending] = useState(false);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef(null);

  // Keep latest participants in a ref so the send helpers can read perms.
  const participantsRef = useRef([]);
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  const send = useCallback((type, payload = {}) => {
    const ws = wsRef.current;
    // Use numeric readyState (1 = OPEN) instead of WebSocket.OPEN, which can
    // be undefined in some bundled/sandboxed environments.
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }, []);

  // Send only the CHANGED elements (fast path — no Redis write on the server).
  const sendCanvasDiff = useCallback((elements) => {
    if (!elements || elements.length === 0) return;
    send("SCENE_UPDATE", { elements });
  }, [send]);

  const sendChat = useCallback((content) => {
    send("chat:send", { content });
  }, [send]);

  const sendPointer = useCallback((pointer, button) => {
    send("MOUSE_LOCATION", { pointer, button });
  }, [send]);

  const setPermissions = useCallback((email, permissions) => {
    send("permissions:set", { email, permissions });
  }, [send]);

  const approveJoin = useCallback((email) => {
    send("join:approve", { email });
  }, [send]);

  const rejectJoin = useCallback((email) => {
    send("join:reject", { email });
  }, [send]);

  const kickUser = useCallback((email) => {
    send("kick", { email });
  }, [send]);

  useEffect(() => {
    if (!roomId || !token) return;
    let cancelled = false;
    const ws = new WebSocket(roomWsUrl(roomId, token));
    wsRef.current = ws;

    ws.onopen = () => {
      if (!cancelled) setConnected(true);
    };
    ws.onclose = () => {
      if (!cancelled) setConnected(false);
    };
    ws.onerror = () => {
      if (!cancelled) setConnected(false);
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      const { type, payload } = msg;

      switch (type) {
        case "INIT":
          setMyClientId(payload.clientId);
          setMyColor(payload.color);
          break;
        case "SCENE_INIT":
          // Full snapshot for late joiners — replace the local scene.
          setCanvasState({ elements: payload.elements || [] });
          break;
        case "SCENE_UPDATE":
          // Incremental delta from another user — pass to Whiteboard to apply.
          setCanvasDiff({ elements: payload.elements || [], by: payload.by });
          break;
        case "MOUSE_LOCATION":
          // Live cursor from another user.
          setRemoteCursors((prev) => ({
            ...prev,
            [payload.clientId]: {
              clientId: payload.clientId,
              color: payload.color,
              pointer: payload.pointer,
              username: payload.username,
            },
          }));
          break;
        case "USER_LEFT":
          setRemoteCursors((prev) => {
            const next = { ...prev };
            delete next[payload.clientId];
            return next;
          });
          break;
        case "participants":
          setParticipants(payload);
          break;
        case "chat:message":
          setMessages((prev) => [...prev, payload]);
          break;
        case "join:request":
          setJoinRequests((prev) =>
            prev.includes(payload.email) ? prev : [...prev, payload.email]
          );
          break;
        case "join:pending":
          if (payload.email === currentUserEmail) setPending(true);
          break;
        case "join:approved":
          setJoinRequests((prev) => prev.filter((e) => e !== payload.email));
          if (payload.email === currentUserEmail) setPending(false);
          break;
        case "join:rejected":
          setJoinRequests((prev) => prev.filter((e) => e !== payload.email));
          setParticipants((prev) => prev.filter((p) => p.email !== payload.email));
          if (payload.email === currentUserEmail) setKicked(true);
          break;
        case "permissions":
          setParticipants((prev) =>
            prev.map((p) =>
              p.email === payload.email ? { ...p, permissions: payload.permissions } : p
            )
          );
          break;
        case "kicked":
          if (payload.email === currentUserEmail) setKicked(true);
          break;
        default:
          break;
      }
    };

    return () => {
      cancelled = true;
      // Only close if it's open(1)/connecting(0) — avoids the benign but noisy
      // "closed before connection established" warning under React StrictMode.
      // Use numeric readyState instead of WebSocket.* constants (which can be
      // undefined in some bundled/sandboxed environments).
      if (ws.readyState === 0 || ws.readyState === 1) {
        ws.close();
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [roomId, token, currentUserEmail]);

  return {
    connected,
    participants,
    messages,
    canvasState,
    canvasDiff,
    remoteCursors,
    myClientId,
    myColor,
    joinRequests,
    kicked,
    pending,
    sendCanvasDiff,
    sendChat,
    sendPointer,
    setPermissions,
    approveJoin,
    rejectJoin,
    kickUser,
  };
}
