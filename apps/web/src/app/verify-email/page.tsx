"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

// A button, not automatic: some email scanners open links and would use the link up.
export default function VerifyEmailPage() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/auth/verify-email", { method: "POST", body: { token: window.location.hash.slice(1) } });
      setDone(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setBusy(false);
  }

  return (
    <section className="mx-auto max-w-md space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">Confirm your email</h1>
      {done ? (
        <p role="status">Thank you. Your email is confirmed.</p>
      ) : (
        <Button size="lg" onClick={confirm} disabled={busy}>
          Confirm my email
        </Button>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p>
        <Link href="/" className="text-sm underline">Go to the home page</Link>
      </p>
    </section>
  );
}
