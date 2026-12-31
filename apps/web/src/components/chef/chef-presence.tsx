"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { apiRequest } from "@/lib/api";

// Keeps the chef's green dot on while they have the site open and in view.
export function ChefPresence() {
  const { user } = useAuth();
  const isChef = user?.roles.includes("HOME_CHEF") ?? false;

  useEffect(() => {
    if (!isChef) return;
    const ping = () => {
      if (document.visibilityState === "visible") {
        apiRequest("/me/chef/presence", { method: "POST" }).catch(() => {});
      }
    };
    ping();
    const timer = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, [isChef]);

  return null;
}
