import { apiRequest } from "@/lib/api";

// The safe user details the API returns. It never includes a password hash.
export type AuthUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
};

// One logged-in device. It never includes the session token or its hash.
export type SessionSummary = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
};

export type RegisterInput = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  // Leave this out entirely when empty. The API rejects an empty phone string.
  phone?: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export function registerAccount(input: RegisterInput) {
  return apiRequest<{ message: string }>("/auth/register", {
    method: "POST",
    body: input,
  });
}

export function logIn(input: LoginInput) {
  return apiRequest<{ user: AuthUser }>("/auth/login", {
    method: "POST",
    body: input,
  });
}

export function logOut() {
  return apiRequest<{ message: string }>("/auth/logout", { method: "POST" });
}

export function getCurrentUser() {
  return apiRequest<{ user: AuthUser }>("/auth/me");
}

export function listSessions() {
  return apiRequest<{ sessions: SessionSummary[] }>("/auth/sessions");
}

export function endSession(id: string) {
  return apiRequest<{ message: string }>(
    `/auth/sessions/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}