"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

export function VerifyBanner() {
  const { user } = useAuth();
  const [unverified, setUnverified] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ verified: boolean }>("/auth/email-status")
      .then((status) => setUnverified(status.verified ? null : user.id))
      .catch(() => {});
  }, [user]);

  // Tied to the user id, so it disappears as soon as they sign out.
  if (!user || unverified !== user.id) return null;

  async function resend() {
    await apiRequest("/auth/resend-verification", { method: "POST" }).then(
      () => setSent(true),
      () => {},
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-3 border-b border-border bg-muted px-4 py-3 text-sm">
      <p>Please confirm your email address ({user.email}).</p>
      {sent ? (
        <p role="status" className="font-medium">Check your inbox and spam folder.</p>
      ) : (
        <Button size="sm" variant="outline" onClick={resend}>
          Send the link
        </Button>
      )}
    </div>
  );
}
