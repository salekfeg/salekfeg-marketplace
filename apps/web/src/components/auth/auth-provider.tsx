"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { getCurrentUser, logOut, type AuthUser } from "@/lib/auth-api";

type AuthStatus = "loading" | "authenticated" | "anonymous";

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  // Asks the API who is logged in. Returns the user, or null when nobody is.
  refresh: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{
    status: AuthStatus;
    user: AuthUser | null;
  }>({ status: "loading", user: null });

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const { user } = await getCurrentUser();
      setState({ status: "authenticated", user });
      return user;
    } catch {
      // A 401 means nobody is logged in. Network trouble shows the logged-out header too.
      setState({ status: "anonymous", user: null });
      return null;
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logOut();
    } catch {
      // Fall through. The check below shows whether we are really logged out.
    }
    await refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  /*useEffect(() => {
    let cancelled = false;

    async function checkAuthentication() {
        try {
        const { user } = await getCurrentUser();

        if (!cancelled) {
            setState({ status: "authenticated", user });
        }
        } catch {
        if (!cancelled) {
            setState({ status: "anonymous", user: null });
        }
        }
    }

    void checkAuthentication();

    return () => {
        cancelled = true;
    };
    }, []);*/

  const value = useMemo(
    () => ({ status: state.status, user: state.user, refresh, signOut }),
    [state, refresh, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return context;
}