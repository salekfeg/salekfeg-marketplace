"use client";

import { ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

// Shows the admin screens only after the second step. The server enforces it too.
// `required` makes setup compulsory (admin screens). Without it, a code is asked only if it is on.
export function TwoFactorGate({ children, required = false, setupNow = false }: { children: ReactNode; required?: boolean; setupNow?: boolean }) {
  const { user } = useAuth();
  const isAdmin = user?.roles.includes("ADMIN") ?? false;
  const [status, setStatus] = useState<{ enabled: boolean; verified: boolean } | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    apiRequest<{ enabled: boolean; verified: boolean }>("/auth/two-factor")
      .then(setStatus)
      .catch((e) => setError(message(e)));
  }, [user]);

  // Everyone else sees whatever the dashboard shows to people who are not admins.
  const needsCode = !!status?.enabled && !status.verified;
  const needsSetup = (required && isAdmin && !status?.verified) || (setupNow && !status?.enabled);
  if (!user || (!codes && !needsCode && !needsSetup)) return children;

  async function start() {
    setError("");
    await apiRequest<{ secret: string; uri: string }>("/auth/two-factor/setup", { method: "POST" })
      .then(setSetup)
      .catch((e) => setError(message(e)));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      if (status?.enabled) {
        await apiRequest("/auth/two-factor/verify", { method: "POST", body: { code } });
        window.location.reload();
        return;
      } else {
        const result = await apiRequest<{ backupCodes: string[] }>("/auth/two-factor/enable", {
          method: "POST",
          body: { code },
        });
        setCodes(result.backupCodes);
      }
      setStatus({ enabled: true, verified: true });
      setCode("");
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <section className="mx-auto my-10 max-w-md space-y-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
        <ShieldCheck aria-hidden="true" className="size-7" />
      </span>
      <h2 className="text-2xl font-semibold">{status?.enabled && !codes ? "Enter your code" : "Protect your account"}</h2>
      <p className="text-sm text-muted-foreground">
        A second step keeps your account safe, even if someone learns your password. It takes about a minute.
      </p>
      {codes ? (
        <>
          <p className="text-sm">
            Save these backup codes somewhere safe. Each works once if you lose your phone. They are not shown again.
          </p>
          <ul className="grid grid-cols-2 gap-2 font-mono">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <Button onClick={() => window.location.reload()}>I have saved them</Button>
        </>
      ) : !status ? (
        <p>Loading…</p>
      ) : !status.enabled && !setup ? (
        <>
          <ol className="space-y-2 text-left text-sm">
            <li>1. Install Google Authenticator or Microsoft Authenticator.</li>
            <li>2. Scan the code we show you.</li>
            <li>3. Enter the 6 digits and save your backup codes.</li>
          </ol>
          <Button onClick={start}>Set it up</Button>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {setup && !status.enabled ? (
            <>
              <p className="text-sm">Scan this in your authenticator app, then enter the 6-digit code.</p>
              <div className="inline-block rounded-lg bg-white p-3">
                <QRCodeSVG value={setup.uri} size={180} />
              </div>
              <p className="break-all text-xs text-muted-foreground">Cannot scan? Type this key: {setup.secret}</p>
            </>
          ) : null}
          <label className="block text-sm font-medium">
            {status.enabled ? "Code from your app, or a backup code" : "Code from your app"}
            <input
              required
              autoFocus
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5"
            />
          </label>
          <Button type="submit">Confirm</Button>
        </form>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
