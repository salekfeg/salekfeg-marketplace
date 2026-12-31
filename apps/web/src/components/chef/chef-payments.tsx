"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

type Setup = {
  available: boolean;
  approved: boolean;
  started: boolean;
  stripeStatus: string;
  canReceivePayouts: boolean;
  commissionAccepted: boolean;
};

const message = (caught: unknown) => (caught instanceof Error ? caught.message : "Something went wrong.");

export function ChefPayments() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Coming back from Stripe, ask it where things stand.
    const returned = new URLSearchParams(window.location.search).has("stripe");
    apiRequest<Setup>(`/me/chef/payments${returned ? "/refresh" : ""}`, returned ? { method: "POST" } : undefined)
      .then(setSetup)
      .catch((caught) => setError(message(caught)));
    if (!returned) return;
    // Stripe can take a little while to approve, so ask again for about half a minute.
    let tries = 0;
    const timer = setInterval(() => {
      apiRequest<Setup>("/me/chef/payments/refresh", { method: "POST" })
        .then((next) => {
          setSetup(next);
          if (next.canReceivePayouts) clearInterval(timer);
        })
        .catch(() => {});
      if (++tries >= 10) clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  async function start() {
    setBusy(true);
    setError("");
    try {
      const { url } = await apiRequest<{ url: string }>("/me/chef/payments/onboarding", {
        method: "POST",
        body: { acceptCommission: true },
      });
      window.location.assign(url);
    } catch (caught) {
      setError(message(caught));
      setBusy(false);
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-6">
      <Link href="/dashboard/chef" className="text-sm underline">
        Back to your chef profile
      </Link>
      <h1 className="text-2xl font-semibold">Payout setup</h1>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {setup ? (
        setup.canReceivePayouts ? (
          <p className="font-medium">You are ready to receive payouts.</p>
        ) : !setup.approved ? (
          <p>Your profile must be approved before you can set up payouts.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Stripe collects your identity and bank details. Salekfeg does not store them.
              {setup.started ? " Your setup is not finished yet." : ""}
            </p>
            {setup.commissionAccepted ? null : (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                I agree that Salekfeg takes 10% commission on my cooking price. No commission is taken on ingredients.
              </label>
            )}
            <Button onClick={start} disabled={busy || !setup.available || (!agreed && !setup.commissionAccepted)}>
              {setup.started ? "Continue with Stripe" : "Set up payouts with Stripe"}
            </Button>
          </>
        )
      ) : error ? null : (
        <p>Loading…</p>
      )}
    </section>
  );
}
