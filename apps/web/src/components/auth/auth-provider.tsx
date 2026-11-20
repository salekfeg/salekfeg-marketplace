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

type AuthState = {
  status: "loading" | "authenticated" | "anonymous";
  user: AuthUser | null;
};

type AuthContextValue = {
  status: AuthState["status"];
  user: AuthUser | null;
  // Asks the API who is logged in. Returns the user, or null when nobody is.
  refresh: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// Asks the API who is logged in. It only fetches. It never sets state.
async function fetchAuthState(): Promise<AuthState> {
  try {
    const { user } = await getCurrentUser();
    return { status: "authenticated", user };
  } catch {
    // A 401 means nobody is logged in. Network trouble shows the logged-out header too.
    return { status: "anonymous", user: null };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    status: "loading",
    user: null,
  });

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    const next = await fetchAuthState();
    setState(next);
    return next.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logOut();
    } catch {
      // Fall through. The check below shows whether we are really logged out.
    }
    await refresh();
  }, [refresh]);

  // Runs once when the site loads. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    let cancelled = false;
    void fetchAuthState().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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