import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ApiError, api, onSessionExpired, renewAccessToken, tokenStore } from "../lib/api.ts";

export type UserRole = "USER" | "ORGANIZER" | "ADMIN";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface Profile extends SessionUser {
  createdAt: string;
}

interface LoginPayload {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
}

interface AuthContextValue {
  user: SessionUser | null;
  /** True while the initial `/me` hydration is running. */
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    try {
      await renewAccessToken();
    } catch {
      // No valid refresh token: the profile request below re-authenticates or fails.
    }
    const profile = await api.get<Profile>("/api/auth/me");
    setUser({ id: profile.id, email: profile.email, name: profile.name, role: profile.role });
  }, []);

  // Hydrate the session on mount: stored tokens -> GET /me
  // (the api client silently refreshes an expired access token).
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      if (!tokenStore.getAccess() && !tokenStore.getRefresh()) {
        setIsLoading(false);
        return;
      }
      try {
        const profile = await api.get<Profile>("/api/auth/me");
        if (!cancelled) {
          setUser({
            id: profile.id,
            email: profile.email,
            name: profile.name,
            role: profile.role,
          });
        }
      } catch {
        tokenStore.clear();
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // The api client clears tokens when refresh fails — drop the user too.
  useEffect(() => onSessionExpired(() => setUser(null)), []);

  const login = useCallback(async (email: string, password: string) => {
    const payload = await api.post<LoginPayload>(
      "/api/auth/login",
      { email, password },
      { auth: false },
    );
    tokenStore.save(payload.accessToken, payload.refreshToken);
    setUser(payload.user);
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      // Register returns 201 with the user only (no tokens),
      // so a successful registration is followed by an automatic login.
      await api.post("/api/auth/register", { name, email, password }, { auth: false });
      const payload = await api.post<LoginPayload>(
        "/api/auth/login",
        { email, password },
        { auth: false },
      );
      tokenStore.save(payload.accessToken, payload.refreshToken);
      setUser(payload.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } catch {
      // Best effort: the session is dropped locally regardless.
    } finally {
      tokenStore.clear();
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      login,
      register,
      logout,
      refreshProfile,
    }),
    [user, isLoading, login, register, logout, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

/** Ukrainian message for any thrown value (ApiError-aware). */
// oxlint-disable-next-line react/only-export-components
export function toUserMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Сталася неочікувана помилка. Спробуйте пізніше.";
}
