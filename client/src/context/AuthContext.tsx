import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import * as api from "../lib/api";
import type { User } from "../lib/types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, department?: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!api.getToken() && !api.getRefreshToken()) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await api.me();
        if (!cancelled) setUser(res.user);
      } catch {
        api.clearTokens();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function login(email: string, password: string) {
    const res = await api.login(email, password);
    api.setToken(res.token);
    api.setRefreshToken(res.refreshToken);
    setUser(res.user);
  }

  async function register(name: string, email: string, password: string, department?: string) {
    const res = await api.register(name, email, password, department);
    api.setToken(res.token);
    api.setRefreshToken(res.refreshToken);
    setUser(res.user);
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    api.clearTokens();
    setUser(null);
  }

  async function logoutAll() {
    await api.logoutAll().catch(() => undefined);
    api.clearTokens();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, logoutAll }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}