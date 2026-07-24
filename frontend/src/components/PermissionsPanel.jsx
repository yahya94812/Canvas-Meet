import React from "react";

const PERMS = [
  { key: "canvas", label: "Canvas", icon: "✏️" },
  { key: "audio", label: "Audio", icon: "🎤" },
  { key: "video", label: "Video", icon: "📹" },
  { key: "chat", label: "Chat", icon: "💬" },
];

export default function PermissionsPanel({ participants, joinRequests, onSetPermissions, onApprove, onReject, onKick }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "0.75rem 1rem", fontWeight: 700, borderBottom: "1px solid var(--border)" }}>
        Permissions
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "0.5rem" }}>
        {joinRequests.length > 0 && (
          <div style={{ marginBottom: "0.75rem" }}>
            <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--accent)", margin: "0.5rem 0.25rem" }}>
              Pending join requests
            </div>
            {joinRequests.map((email) => (
              <div key={email} style={rowStyle}>
                <div style={{ flex: 1 }}>{email}</div>
                <button className="btn btn-primary" style={smallBtn} onClick={() => onApprove(email)}>
                  Approve
                </button>
                <button className="btn btn-ghost" style={smallBtn} onClick={() => onReject(email)}>
                  Reject
                </button>
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-muted)", margin: "0.5rem 0.25rem" }}>
          Participants
        </div>
        {participants.map((p) => (
          <div key={p.email} style={rowStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1, minWidth: 0 }}>
              <div style={avatarStyle}>{p.name?.[0]?.toUpperCase()}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: "0.9rem", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {p.name}
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  {p.is_admin ? "Admin" : p.approved ? "Participant" : "Pending"}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "0.25rem" }}>
              {PERMS.map(({ key, icon }) => (
                <button
                  key={key}
                  title={`${PERMS.find((x) => x.key === key).label}: ${p.permissions[key] ? "on" : "off"}`}
                  onClick={() => !p.is_admin && onSetPermissions(p.email, { ...p.permissions, [key]: !p.permissions[key] })}
                  disabled={p.is_admin}
                  style={{
                    ...permBtn,
                    background: p.permissions[key] ? "var(--accent-soft)" : "var(--panel-soft)",
                    color: p.permissions[key] ? "var(--accent)" : "var(--text-muted)",
                    opacity: p.is_admin ? 0.5 : 1,
                    textDecoration: p.permissions[key] ? "none" : "line-through",
                  }}
                >
                  {icon}
                </button>
              ))}
              {!p.is_admin && (
                <button
                  title="Remove from call"
                  onClick={() => onKick(p.email)}
                  style={{ ...permBtn, background: "#fee2e2", color: "var(--danger)" }}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const rowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  padding: "0.5rem",
  borderBottom: "1px solid var(--border)",
};
const avatarStyle = {
  width: 30,
  height: 30,
  borderRadius: "50%",
  background: "var(--accent)",
  color: "#fff",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontWeight: 700,
  fontSize: "0.8rem",
  flexShrink: 0,
};
const smallBtn = { padding: "0.3rem 0.6rem", fontSize: "0.8rem" };
const permBtn = {
  border: "1px solid var(--border)",
  borderRadius: 6,
  width: 30,
  height: 30,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "0.85rem",
  cursor: "pointer",
};
