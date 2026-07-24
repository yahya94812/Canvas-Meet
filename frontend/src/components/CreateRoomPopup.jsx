import React, { useState } from "react";
import Modal from "./Modal.jsx";

export default function CreateRoomPopup({ onClose, onCreate, onJoin }) {
  const [roomName, setRoomName] = useState("");
  const [created, setCreated] = useState(null); // { room_id, invite_token, room_name }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleGenerate() {
    if (!roomName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onCreate(roomName.trim());
      setCreated(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function handleJoin() {
    if (!created) return;
    onJoin(created);
  }

  const inviteUrl = created
    ? `${window.location.origin}/join?token=${created.invite_token}`
    : null;

  function copyLink() {
    navigator.clipboard?.writeText(inviteUrl);
  }

  return (
    <Modal
      title={created ? "Room created" : "Create a room"}
      subtitle={created ? "Share the link below, then join the room." : "Give your room a name to get started."}
      onClose={onClose}
      footer={
        created ? (
          <div style={{ display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={copyLink}>
              Copy link
            </button>
            <button className="btn btn-primary" onClick={handleJoin}>
              Join
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={handleGenerate} disabled={busy || !roomName.trim()}>
              {busy ? "Creating…" : "Generate Link"}
            </button>
          </div>
        )
      }
    >
      {error && <p style={{ color: "var(--danger)", marginBottom: "0.75rem" }}>{error}</p>}

      {!created && (
        <input
          className="field"
          placeholder="Enter room name"
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          autoFocus
          onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
        />
      )}

      {created && (
        <div>
          <p style={{ margin: "0 0 0.4rem", fontWeight: 600 }}>{created.room_name}</p>
          <input className="field" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} />
        </div>
      )}
    </Modal>
  );
}
