import React, { useEffect, useRef, useState } from "react";

export default function ChatPanel({ messages, onSend, canChat }) {
  const [text, setText] = useState("");
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  function submit() {
    const v = text.trim();
    if (!v || !canChat) return;
    onSend(v);
    setText("");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "0.75rem 1rem", fontWeight: 700, borderBottom: "1px solid var(--border)" }}>
        In-call messages
      </div>
      <div ref={listRef} style={{ flex: 1, overflowY: "auto", padding: "0.75rem" }}>
        {messages.length === 0 ? (
          <div
            style={{
              height: "100%",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-muted)",
              textAlign: "center",
              gap: "0.5rem",
            }}
          >
            <div style={{ fontSize: "2rem" }}>💬</div>
            <div>No chat messages yet</div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} style={{ marginBottom: "0.6rem" }}>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {m.sender} · {new Date(m.timestamp * 1000).toLocaleTimeString()}
              </div>
              <div style={{ background: "var(--panel-soft)", padding: "0.5rem 0.7rem", borderRadius: 8, marginTop: 2 }}>
                {m.content}
              </div>
            </div>
          ))
        )}
      </div>
      <div style={{ padding: "0.6rem", borderTop: "1px solid var(--border)", display: "flex", gap: "0.5rem" }}>
        <input
          className="field"
          placeholder={canChat ? "Type a message…" : "Chat is disabled for you"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={!canChat}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="btn btn-primary" onClick={submit} disabled={!canChat || !text.trim()}>
          Send
        </button>
      </div>
    </div>
  );
}
