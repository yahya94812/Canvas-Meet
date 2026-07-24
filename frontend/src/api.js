const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export async function exchangeGoogleCode(code) {
  const res = await fetch(`${API_BASE_URL}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Auth exchange failed: ${text}`);
  }

  return res.json(); // { access_token, token_type, user }
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------
export async function createRoom(token, roomName) {
  const res = await fetch(`${API_BASE_URL}/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(token) },
    body: JSON.stringify({ room_name: roomName }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Create room failed: ${text}`);
  }
  return res.json(); // { room_id, room_name, admin_email, invite_token }
}

export async function getRoom(token, roomId) {
  const res = await fetch(`${API_BASE_URL}/rooms/${roomId}`, {
    headers: authHeaders(token),
  });
  if (!res.ok) throw new Error("Room not found");
  return res.json();
}

export async function requestJoin(token, inviteToken) {
  const res = await fetch(`${API_BASE_URL}/rooms/join-request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(token) },
    body: JSON.stringify({ invite_token: inviteToken }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Join request failed: ${text}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// LiveKit
// ---------------------------------------------------------------------------
export async function getLiveKitToken(token, roomId) {
  const res = await fetch(`${API_BASE_URL}/livekit/${roomId}/token`, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`LiveKit token failed: ${text}`);
  }
  return res.json(); // { token, url, permissions }
}

// ---------------------------------------------------------------------------
// WebSocket helper
// ---------------------------------------------------------------------------
export function roomWsUrl(roomId, token) {
  const base = API_BASE_URL.replace(/^http/, "ws");
  return `${base}/ws/${roomId}?token=${encodeURIComponent(token)}`;
}