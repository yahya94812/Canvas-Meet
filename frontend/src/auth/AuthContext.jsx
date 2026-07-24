import React, { createContext, useContext, useEffect, useState } from "react";

const AuthContext = createContext(null);

const TOKEN_KEY = "access_token";
const USER_KEY = "user";
const INTENT_KEY = "cm_intent";

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  });
  const [intent, setIntent] = useState(() => localStorage.getItem(INTENT_KEY));

  useEffect(() => {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }, [token]);

  useEffect(() => {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  }, [user]);

  function login(accessToken, userData) {
    setToken(accessToken);
    setUser(userData);
  }

  function logout() {
    setToken(null);
    setUser(null);
    setIntent(null);
  }

  function setPendingIntent(value) {
    setIntent(value);
    if (value) localStorage.setItem(INTENT_KEY, value);
    else localStorage.removeItem(INTENT_KEY);
  }

  function consumeIntent() {
    const v = intent;
    setPendingIntent(null);
    return v;
  }

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: !!token,
        login,
        logout,
        intent,
        setPendingIntent,
        consumeIntent,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}