import React, { useState } from "react";
import Modal from "./Modal.jsx";

export default function JoinRoomPopup({ onClose, onJoin, initialUrl }) {
  const [url, setUrl] = useState(initialUrl || "");

  function extractToken(value) {
    // Invite links look like http://host/#/join?token=...  or  ...?token=...
    try {
      const u = new URL(value, window.location.origin);
      const tok = u.searchParams.get("token") || u.hash.match(/token=([^&]+)/)?.[1];
      return tok || value.trim();
    } catch {
      return value.trim();
    }
  }

  function handleJoin() {
    const tok = extractToken(url);
    if (!tok) return;
    onJoin(tok);
  }

  return (
    <Modal
      title="Join a room"
      subtitle="Paste the invite link you received below."
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleJoin} disabled={!url.trim()}>
            Join
          </button>
        </div>
      }
    >
      <input
        className="field"
        placeholder="Paste invite link…"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        autoFocus
        onKeyDown={(e) => e.key === "Enter" && handleJoin()}
      />
    </Modal>
  );
}
