import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { SetupStatus, User } from "@/types";
import { useI18n } from "@/i18n";
import { useTheme } from "./ThemeContext";

interface AuthContextValue {
  user: User | null;
  setupStatus: SetupStatus | null;
  loading: boolean;
  isInitialized: boolean;
  hasPermission: (code: string) => boolean;
  hasAnyPermission: (codes: string[]) => boolean;
  refreshAuth: () => Promise<void>;
  refreshSetupStatus: () => Promise<SetupStatus>;
  login: (username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLang } = useI18n();
  const { setTheme } = useTheme();

  const refreshSetupStatus = useCallback(async () => {
    const st = await api.get<SetupStatus>("/api/v1/setup/status");
    setSetupStatus(st);
    return st;
  }, []);

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const st = await refreshSetupStatus();
      if (!st.initialized) {
        setUser(null);
        return;
      }
      try {
        const res = await api.get<{ user: User }>("/api/v1/auth/me");
        setUser(res.user);
        if (res.user.preferred_language) setLang(res.user.preferred_language);
      } catch {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [refreshSetupStatus, setLang]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const login = async (username: string, password: string) => {
    const res = await api.post<{ user: User }>("/api/v1/auth/login", { username, password });
    setUser(res.user);
    if (res.user.preferred_language) setLang(res.user.preferred_language);
    if (res.user.preferred_theme) setTheme(res.user.preferred_theme);
    return res.user;
  };

  const logout = async () => {
    try {
      await api.post("/api/v1/auth/logout");
    } finally {
      setUser(null);
    }
  };

  const hasPermission = useCallback(
    (code: string) => {
      if (!user) return false;
      if (user.is_superadmin) return true;
      return Boolean(user.permissions?.includes(code));
    },
    [user]
  );

  const hasAnyPermission = useCallback(
    (codes: string[]) => {
      if (!user) return false;
      if (user.is_superadmin) return true;
      return codes.some((c) => user.permissions?.includes(c));
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        setupStatus,
        loading,
        isInitialized: Boolean(setupStatus?.initialized),
        hasPermission,
        hasAnyPermission,
        refreshAuth,
        refreshSetupStatus,
        login,
        logout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
