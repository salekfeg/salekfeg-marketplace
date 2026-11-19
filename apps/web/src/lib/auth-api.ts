import { apiRequest } from "@/lib/api";

// The safe user details the API returns. It never includes a password hash.
export type AuthUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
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