import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { createRoom, requestJoin } from "../api.js";
import AuthPopup from "../components/AuthPopup.jsx";
import JoinRoomPopup from "../components/JoinRoomPopup.jsx";
import CreateRoomPopup from "../components/CreateRoomPopup.jsx";

export default function Home() {
  const { user, isAuthenticated, logout, intent, consumeIntent, setPendingIntent } = useAuth();
  const navigate = useNavigate();

  // Which popup is open: null | "auth" | "join" | "create"
  const [popup, setPopup] = useState(null);
  // Pre-fill for the join popup (used by direct join-link flow).
  const [pendingJoinToken, setPendingJoinToken] = useState(null);

  // ---- Join via invite link ----
  // `joinWithToken` handles both the direct-link flow and the manual popup.
  async function joinWithToken(token) {
    if (!token) return;
    if (!isAuthenticated) {
      // Not logged in: remember the token, prompt Google login, resume after.
      setPendingJoinToken(token);
      setPendingIntent("join");
      setPopup("auth");
      return;
    }
    try {
      await requestJoin(localStorage.getItem("access_token"), token);
      // Decode the invite token to get the room_id (it's in the JWT payload).
      const payload = JSON.parse(atob(token.split(".")[1]));
      navigate(`/meet/${payload.room_id}`);
    } catch (e) {
      alert(e.message);
    }
  }

  // ---- Direct join-link flow: /join?token=... ----
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tok = params.get("token");
    if (tok) {
      // Clean the URL so a refresh doesn't re-trigger.
      window.history.replaceState(null, "", window.location.pathname);
      joinWithToken(tok);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Resume intent after login ----
  useEffect(() => {
    if (!isAuthenticated) return;
    if (intent === "join" && pendingJoinToken) {
      // Came back from Google login via a direct join link.
      consumeIntent();
      joinWithToken(pendingJoinToken);
      setPendingJoinToken(null);
    } else if (intent === "join") {
      setPopup("join");
      consumeIntent();
    } else if (intent === "create") {
      setPopup("create");
      consumeIntent();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, intent]);

  function requireAuth(action) {
    if (isAuthenticated) {
      action();
    } else {
      setPendingIntent(action === openCreate ? "create" : "join");
      setPopup("auth");
    }
  }

  function openJoin() {
    setPopup("join");
  }
  function openCreate() {
    setPopup("create");
  }

  async function handleCreate(roomName) {
    return createRoom(localStorage.getItem("access_token"), roomName);
  }

  function handleJoinCreated(created) {
    navigate(`/meet/${created.room_id}`);
  }

  return (
    <div style={styles.page}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.logo}>🎨 Canvas-Meet</span>
          <button className="btn btn-ghost" onClick={() => requireAuth(openJoin)}>
            Join Room
          </button>
          <button className="btn btn-ghost" onClick={() => requireAuth(openCreate)}>
            Create Room
          </button>
        </div>
        <div style={styles.headerRight}>
          {isAuthenticated ? (
            <div style={styles.userBox}>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>{user?.name}</div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{user?.email}</div>
              </div>
              <button className="btn btn-ghost" onClick={logout}>
                Logout
              </button>
            </div>
          ) : (
            <button className="btn btn-primary" onClick={() => setPopup("auth")}>
              Login
            </button>
          )}
        </div>
      </header>

      {/* Content */}
      <main style={styles.main}>
        {/* Row 1: hero + demo */}
        <section style={styles.row}>
          <div style={styles.hero}>
            <h1 style={styles.heroTitle}>Share ideas. Draw together. Meet live.</h1>
            <p style={styles.heroSub}>
              Canvas-Meet is a real-time collaboration space with a shared whiteboard, live audio &
              video, and instant messaging — all in one room.
            </p>
          </div>
          <div style={styles.demoBox}>
            <div style={styles.demoPlaceholder}>▶ Demo video</div>
          </div>
        </section>

        {/* Row 2: join */}
        <section style={styles.row}>
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>Join a room</h2>
            <p style={styles.cardText}>
              Got an invite link from a host? Paste it to jump straight into the whiteboard and call.
            </p>
            <button className="btn btn-primary" onClick={() => requireAuth(openJoin)}>
              Join Room
            </button>
          </div>
          <div style={styles.cardSoft}>
            <p style={styles.cardText}>
              After you click <strong>Join Room</strong>, paste the invite URL you received. If you
              aren't signed in yet, you'll be asked to continue with Google first.
            </p>
          </div>
        </section>

        {/* Row 3: create */}
        <section style={styles.row}>
          <div style={styles.cardSoft}>
            <p style={styles.cardText}>
              Hosting? Create a room, name it, and we'll generate a secure invite link you can share.
              You control who joins and what they can do.
            </p>
          </div>
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>Create a room</h2>
            <p style={styles.cardText}>
              Spin up a live session with a shared canvas, audio/video, and chat in seconds.
            </p>
            <button className="btn btn-primary" onClick={() => requireAuth(openCreate)}>
              Create Room
            </button>
          </div>
        </section>
      </main>

      {/* Popups */}
      {popup === "auth" && (
        <AuthPopup
          onClose={() => setPopup(null)}
          intent={intent}
        />
      )}
      {popup === "join" && (
        <JoinRoomPopup
          onClose={() => setPopup(null)}
          onJoin={joinWithToken}
          initialUrl={pendingJoinToken ? `?token=${pendingJoinToken}` : ""}
        />
      )}
      {popup === "create" && (
        <CreateRoomPopup
          onClose={() => setPopup(null)}
          onCreate={handleCreate}
          onJoin={handleJoinCreated}
        />
      )}
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%)",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "1rem 2rem",
    borderBottom: "1px solid var(--border)",
    background: "rgba(255,255,255,0.8)",
    backdropFilter: "blur(8px)",
    position: "sticky",
    top: 0,
    zIndex: 10,
  },
  headerLeft: { display: "flex", alignItems: "center", gap: "0.75rem" },
  headerRight: { display: "flex", alignItems: "center" },
  logo: { fontWeight: 800, fontSize: "1.1rem", marginRight: "0.5rem" },
  userBox: { display: "flex", alignItems: "center", gap: "0.75rem" },
  main: { maxWidth: 1100, margin: "0 auto", padding: "2.5rem 2rem" },
  row: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "1.5rem",
    marginBottom: "1.5rem",
    alignItems: "stretch",
  },
  hero: { padding: "1.5rem 0" },
  heroTitle: { fontSize: "2.5rem", margin: "0 0 1rem", lineHeight: 1.15 },
  heroSub: { fontSize: "1.1rem", color: "var(--text-muted)", maxWidth: 460, margin: 0 },
  demoBox: {
    background: "#0f172a",
    borderRadius: "var(--radius)",
    minHeight: 220,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  demoPlaceholder: { color: "#94a3b8", fontWeight: 600 },
  card: {
    background: "var(--panel)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius)",
    padding: "1.75rem",
    boxShadow: "var(--shadow-sm)",
  },
  cardSoft: {
    background: "transparent",
    border: "1px dashed var(--border)",
    borderRadius: "var(--radius)",
    padding: "1.75rem",
    display: "flex",
    alignItems: "center",
  },
  cardTitle: { margin: "0 0 0.5rem", fontSize: "1.3rem" },
  cardText: { color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 1.25rem" },
};
