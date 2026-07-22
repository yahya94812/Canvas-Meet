import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { exchangeGoogleCode } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

export default function Callback() {
  const [searchParams] = useSearchParams();
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const { login } = useAuth();
  const hasRun = useRef(false); // guard against React StrictMode double-invoke

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const code = searchParams.get("code");
    const googleError = searchParams.get("error");

    if (googleError) {
      setError(`Google sign-in was cancelled or failed: ${googleError}`);
      return;
    }

    if (!code) {
      setError("No authorization code returned by Google.");
      return;
    }

    exchangeGoogleCode(code)
      .then(({ access_token, user }) => {
        login(access_token, user);
        navigate("/dashboard", { replace: true });
      })
      .catch((err) => setError(err.message));
  }, [searchParams, login, navigate]);

  if (error) {
    return (
      <div style={styles.wrap}>
        <p style={styles.error}>{error}</p>
        <a href="/login">Back to login</a>
      </div>
    );
  }

  return (
    <div style={styles.wrap}>
      <p>Signing you in…</p>
    </div>
  );
}

const styles = {
  wrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "100vh",
    fontFamily: "system-ui, sans-serif",
    gap: "1rem",
  },
  error: { color: "#c0392b" },
};