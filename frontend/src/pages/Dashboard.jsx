import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div style={styles.wrap}>
      <div style={styles.card}>
        {user?.profile_pic_url && (
          <img src={user.profile_pic_url} alt="" style={styles.avatar} />
        )}
        <h1 style={styles.title}>Welcome{user?.name ? `, ${user.name}` : ""}</h1>
        <p style={styles.subtitle}>{user?.email}</p>
        <button style={styles.button} onClick={handleLogout}>
          Log out
        </button>
      </div>
    </div>
  );
}

const styles = {
  wrap: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "100vh",
    fontFamily: "system-ui, sans-serif",
    background: "#f5f5f5",
  },
  card: {
    background: "#fff",
    padding: "2.5rem",
    borderRadius: "12px",
    boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
    textAlign: "center",
    minWidth: "320px",
  },
  avatar: { width: 64, height: 64, borderRadius: "50%", marginBottom: "1rem" },
  title: { margin: 0, fontSize: "1.4rem" },
  subtitle: { color: "#666", marginTop: "0.5rem", marginBottom: "1.5rem" },
  button: {
    padding: "0.6rem 1.25rem",
    fontSize: "0.95rem",
    borderRadius: "8px",
    border: "1px solid #ccc",
    background: "#fff",
    cursor: "pointer",
  },
};