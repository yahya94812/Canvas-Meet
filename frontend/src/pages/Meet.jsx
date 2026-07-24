import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { getLiveKitToken, getRoom } from "../api.js";
import { useRoomSocket } from "../hooks/useRoomSocket.js";
import { useLiveKit } from "../hooks/useLiveKit.js";
import Whiteboard from "../components/Whiteboard.jsx";
import VideoPanel from "../components/VideoPanel.jsx";
import ChatPanel from "../components/ChatPanel.jsx";
import PermissionsPanel from "../components/PermissionsPanel.jsx";

export default function Meet() {
  const { roomId } = useParams();
  const { token, user } = useAuth();
  const navigate = useNavigate();

  const [roomMeta, setRoomMeta] = useState(null);
  const [lkToken, setLkToken] = useState(null);
  const [lkUrl, setLkUrl] = useState(null);
  const [activeTab, setActiveTab] = useState("video"); // video | chat | permissions
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [pinned, setPinned] = useState(null);
  const [error, setError] = useState(null);

  // Fetch room metadata on mount.
  useEffect(() => {
    if (!roomId || !token) return;
    getRoom(token, roomId)
      .then((meta) => setRoomMeta(meta))
      .catch((e) => setError(e.message));
  }, [roomId, token]);

  const ws = useRoomSocket(roomId, token, user?.email);

  // Current participant object (for permission checks).
  const me = useMemo(
    () => ws.participants.find((p) => p.email === user?.email),
    [ws.participants, user?.email]
  );
  const isAdmin = !!me?.is_admin;
  const isApproved = !!me?.approved || isAdmin;
  const myPerms = me?.permissions || { canvas: true, audio: true, video: true, chat: true };

  // Fetch a LiveKit token only once the user is approved (admin is always approved).
  useEffect(() => {
    if (!roomId || !token || !isApproved || lkToken) return;
    getLiveKitToken(token, roomId)
      .then((res) => {
        setLkToken(res.token);
        setLkUrl(res.url);
      })
      .catch((e) => console.warn("LiveKit token failed:", e.message));
  }, [roomId, token, isApproved, lkToken]);

  const lk = useLiveKit(lkToken, lkUrl, !!lkToken, myPerms);

  // If kicked, leave the room.
  useEffect(() => {
    if (ws.kicked) {
      alert("You were removed from the room.");
      navigate("/");
    }
  }, [ws.kicked, navigate]);

  if (error) {
    return (
      <div style={centerStyle}>
        <p style={{ color: "var(--danger)" }}>{error}</p>
        <button className="btn btn-primary" onClick={() => navigate("/")}>
          Back home
        </button>
      </div>
    );
  }

  if (!roomMeta) {
    return <div style={centerStyle}>Loading room…</div>;
  }

  // Waiting for admin approval (non-admin users who just joined).
  if (ws.pending && !isApproved) {
    return (
      <div style={centerStyle}>
        <div style={{ textAlign: "center", maxWidth: 360 }}>
          <div style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}>⏳</div>
          <h2 style={{ margin: "0 0 0.5rem" }}>Waiting for approval</h2>
          <p style={{ color: "var(--text-muted)", marginBottom: "1.5rem" }}>
            The room admin needs to approve your request to join. You'll enter automatically once approved.
          </p>
          <button className="btn btn-ghost" onClick={() => navigate("/")}>
            Leave waiting room
          </button>
        </div>
      </div>
    );
  }

  const participantCount = ws.participants.length;

  return (
    <div style={styles.page}>
      {/* Top bar */}
      <header style={styles.topbar}>
        <div style={{ fontWeight: 800 }}>🎨 {roomMeta.room_name}</div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <AvcStatus state={lk.connectionState} error={lk.error} publishWarning={lk.publishWarning} />
          <span style={styles.count}>👥 {participantCount}</span>
          {isAdmin && <span style={styles.badge}>Admin</span>}
          {!sidebarOpen && (
            <button className="btn btn-ghost" style={{ padding: "0.35rem 0.6rem" }} onClick={() => setSidebarOpen(true)}>
              ☰
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      <div style={styles.body}>
        {/* Main area */}
        <div style={styles.main}>
          {/* Spotlight video */}
          {pinned && (
            <Spotlight
              identity={pinned}
              participants={[lk.localParticipant, ...lk.participants].filter(Boolean)}
              onMinimize={() => setPinned(null)}
            />
          )}

          {/* Whiteboard */}
          <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
            <Whiteboard
              canvasState={ws.canvasState}
              canvasDiff={ws.canvasDiff}
              remoteCursors={ws.remoteCursors}
              onCanvasDiff={(changedElements) => ws.sendCanvasDiff(changedElements)}
              onPointer={(pointer, button) => ws.sendPointer(pointer, button)}
              canEdit={myPerms.canvas}
            />
          </div>

          {/* Call controls */}
          <CallControls
            micOn={lk.isMicOn}
            camOn={lk.isCamOn}
            sharing={lk.isSharing}
            canAudio={myPerms.audio}
            canVideo={myPerms.video}
            onToggleMic={lk.toggleMic}
            onToggleCam={lk.toggleCam}
            onToggleShare={lk.toggleScreenShare}
            onLeave={() => navigate("/")}
          />
        </div>

        {/* Sidebar */}
        {sidebarOpen && (
          <aside style={styles.sidebar}>
            <div style={styles.sidebarHeader}>
              <span style={{ fontWeight: 700, textTransform: "capitalize" }}>{activeTab}</span>
              <button className="close" style={closeBtn} onClick={() => setSidebarOpen(false)}>
                ×
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              {activeTab === "video" && (
                <VideoPanel
                  localParticipant={lk.localParticipant}
                  participants={lk.participants}
                  pinned={pinned}
                  onPin={setPinned}
                />
              )}
              {activeTab === "chat" && (
                <ChatPanel
                  messages={ws.messages}
                  onSend={ws.sendChat}
                  canChat={myPerms.chat}
                />
              )}
              {activeTab === "permissions" && isAdmin && (
                <PermissionsPanel
                  participants={ws.participants}
                  joinRequests={ws.joinRequests}
                  onSetPermissions={ws.setPermissions}
                  onApprove={ws.approveJoin}
                  onReject={ws.rejectJoin}
                  onKick={ws.kickUser}
                />
              )}
            </div>

            {/* Tab strip */}
            <nav style={styles.tabs}>
              <TabButton active={activeTab === "video"} onClick={() => setActiveTab("video")} icon="📹" label="Video" />
              <TabButton active={activeTab === "chat"} onClick={() => setActiveTab("chat")} icon="💬" label="Chat" />
              {isAdmin && (
                <TabButton
                  active={activeTab === "permissions"}
                  onClick={() => setActiveTab("permissions")}
                  icon="⚙️"
                  label="Perms"
                />
              )}
            </nav>
          </aside>
        )}
      </div>
    </div>
  );
}

function AvcStatus({ state, error, publishWarning }) {
  // livekit-client ConnectionState is a STRING enum:
  //   "disconnected" | "connecting" | "reconnecting" | "connected"
  let label = "AV: off";
  let color = "var(--text-muted)";
  if (state === "connecting" || state === "signalReconnecting") {
    label = "AV: connecting…";
    color = "#f59e0b";
  } else if (state === "connected") {
    // Connected to LiveKit. If camera/mic publish failed (browser denied
    // permission), show a "live" badge with a warning tooltip — the user can
    // still receive others' audio/video and retry by clicking the mic/cam
    // buttons after granting permission.
    label = publishWarning ? "AV: live (no cam/mic)" : "AV: live";
    color = publishWarning ? "#f59e0b" : "var(--success)";
  } else if (state === "reconnecting") {
    label = "AV: reconnecting…";
    color = "#f59e0b";
  } else if (error) {
    label = "AV: error";
    color = "var(--danger)";
  }
  return (
    <span
      title={publishWarning || error || label}
      style={{
        fontSize: "0.72rem",
        fontWeight: 700,
        color,
        background: color === "var(--success)" ? "#dcfce7" : "var(--panel-soft)",
        padding: "0.15rem 0.5rem",
        borderRadius: 6,
        border: `1px solid ${color}33`,
        cursor: error ? "help" : "default",
      }}
    >
      ● {label}
    </span>
  );
}

function Spotlight({ identity, participants, onMinimize }) {
  const p = participants.find((x) => x.identity === identity);
  return (
    <div style={styles.spotlight}>
      <div style={{ position: "relative", width: "100%", height: "100%", background: "#000", borderRadius: 10, overflow: "hidden" }}>
        {p?.videoTrack && <SpotlightVideo participant={p} />}
        {!p?.videoTrack && (
          <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
            {p?.name}
          </div>
        )}
        <div style={{ position: "absolute", bottom: 8, left: 10, color: "#fff", fontWeight: 600 }}>{p?.name}</div>
        <button onClick={onMinimize} style={styles.minimizeBtn}>
          ▾ Minimize
        </button>
      </div>
    </div>
  );
}

function SpotlightVideo({ participant }) {
  const videoRef = React.useRef(null);
  const audioRef = React.useRef(null);
  React.useEffect(() => {
    const el = videoRef.current;
    if (!el || !participant.videoTrack) return;
    participant.videoTrack.attach(el);
    return () => {
      try {
        participant.videoTrack.detach(el);
      } catch {
        /* noop */
      }
    };
  }, [participant]);
  // Attach remote audio so the spotlighted participant can be heard.
  React.useEffect(() => {
    const el = audioRef.current;
    if (!el || !participant.audioTrack || participant.isLocal) return;
    participant.audioTrack.attach(el);
    return () => {
      try {
        participant.audioTrack.detach(el);
      } catch {
        /* noop */
      }
    };
  }, [participant]);
  return (
    <>
      {!participant.isLocal && <audio ref={audioRef} autoPlay />}
      <video ref={videoRef} autoPlay playsInline muted={participant.isLocal} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
    </>
  );
}

function CallControls({ micOn, camOn, sharing, canAudio, canVideo, onToggleMic, onToggleCam, onToggleShare, onLeave }) {
  return (
    <div style={styles.controls}>
      <ControlButton active={micOn} disabled={!canAudio} onClick={onToggleMic} title="Mic">
        {micOn ? "🎤" : "🔇"}
      </ControlButton>
      <ControlButton active={camOn} disabled={!canVideo} onClick={onToggleCam} title="Camera">
        {camOn ? "📹" : "🎥"}
      </ControlButton>
      <ControlButton active={sharing} onClick={onToggleShare} title="Screen share">
        🖥️
      </ControlButton>
      <button className="btn btn-danger" style={{ marginLeft: "0.5rem" }} onClick={onLeave}>
        End call
      </button>
    </div>
  );
}

function ControlButton({ active, disabled, onClick, title, children }) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 44,
        height: 44,
        borderRadius: "50%",
        border: "none",
        background: active ? "var(--accent)" : "var(--bg-soft)",
        color: "#fff",
        fontSize: "1.1rem",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {children}
    </button>
  );
}

function TabButton({ active, onClick, icon, label }) {
  return (
    <button
      onClick={onClick}
      style={{
        flex: 1,
        background: active ? "var(--accent-soft)" : "transparent",
        color: active ? "var(--accent)" : "var(--text-muted)",
        border: "none",
        borderTop: active ? "2px solid var(--accent)" : "2px solid transparent",
        padding: "0.6rem 0.25rem",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.15rem",
        fontSize: "0.7rem",
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      <span style={{ fontSize: "1.1rem" }}>{icon}</span>
      {label}
    </button>
  );
}

const centerStyle = {
  height: "100vh",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "1rem",
};

const styles = {
  page: { height: "100vh", display: "flex", flexDirection: "column", background: "#f1f5f9" },
  topbar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "0.6rem 1rem",
    background: "#fff",
    borderBottom: "1px solid var(--border)",
  },
  count: { fontSize: "0.85rem", color: "var(--text-muted)", fontWeight: 600 },
  badge: {
    background: "var(--accent)",
    color: "#fff",
    fontSize: "0.7rem",
    fontWeight: 700,
    padding: "0.15rem 0.5rem",
    borderRadius: 6,
  },
  body: { flex: 1, display: "flex", minHeight: 0 },
  main: { flex: 1, display: "flex", flexDirection: "column", minWidth: 0, padding: "0.75rem", gap: "0.75rem" },
  spotlight: { height: 200, flexShrink: 0 },
  sidebar: {
    width: 340,
    flexShrink: 0,
    background: "#fff",
    borderLeft: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
  },
  sidebarHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "0.6rem 0.75rem",
    borderBottom: "1px solid var(--border)",
  },
  tabs: { display: "flex", borderTop: "1px solid var(--border)" },
  controls: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.6rem",
    background: "#fff",
    borderRadius: 12,
    boxShadow: "var(--shadow-sm)",
  },
  minimizeBtn: {
    position: "absolute",
    top: 8,
    right: 10,
    background: "rgba(0,0,0,0.6)",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "0.2rem 0.5rem",
    fontSize: "0.75rem",
    cursor: "pointer",
  },
};

const closeBtn = {
  background: "transparent",
  color: "var(--text-muted)",
  fontSize: "1.25rem",
  border: "none",
  cursor: "pointer",
  padding: "0 0.4rem",
};
