"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

const input = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5";

export default function ForgotPasswordPage() {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiRequest("/auth/forgot-password", { method: "POST", body: { email: value } });
      setDone(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setBusy(false);
  }

  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-semibold">Forgot your password?</h1>
      {done ? (
        <p role="status" className="mt-4">If that email has an account, we have sent it a link. It works for 30 minutes.</p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm font-medium">
            Email
            <input type="email" autoComplete="email" required value={value} onChange={(e) => setValue(e.target.value)} className={input} />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" size="lg" disabled={busy}>
            Send me a link
          </Button>
        </form>
      )}
      <Link href="/login" className="mt-6 inline-block text-sm underline">
        Back to sign in
      </Link>
    </section>
  );
}
