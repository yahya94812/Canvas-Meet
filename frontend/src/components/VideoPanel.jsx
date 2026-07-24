import React from "react";
import VideoTile from "./VideoTile.jsx";

export default function VideoPanel({ localParticipant, participants, pinned, onPin }) {
  const all = [localParticipant, ...participants].filter(Boolean);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "0.75rem 1rem", fontWeight: 700, borderBottom: "1px solid var(--border)" }}>
        Participants ({all.length})
      </div>
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "0.75rem",
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "0.6rem",
          alignContent: "start",
        }}
      >
        {all.map((p) => (
          <VideoTile
            key={p.identity}
            participant={p}
            label={p.name + (p.isLocal ? " (you)" : "")}
            pinned={pinned === p.identity}
            onPin={() => onPin(pinned === p.identity ? null : p.identity)}
          />
        ))}
      </div>
    </div>
  );
}
