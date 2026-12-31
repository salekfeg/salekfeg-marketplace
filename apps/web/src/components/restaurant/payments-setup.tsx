"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

type Payments = {
  available: boolean;
  countrySupported: boolean;
  approved: boolean;
  started: boolean;
  stripeStatus: "NOT_STARTED" | "PENDING" | "RESTRICTED" | "ACTIVE" | "REJECTED";
  canReceivePayouts: boolean;
  commission: { commissionBasisPoints: number; accepted: boolean };
};

const STATUS_TEXT: Record<Payments["stripeStatus"], string> = {
  NOT_STARTED: "Not started",
  PENDING: "Set-up not finished",
  RESTRICTED: "Stripe is reviewing your details or needs more information",
  ACTIVE: "Ready to receive payouts",
  REJECTED: "Stripe could not approve this account. Please contact support.",
};

export function PaymentsSetup() {
  const [data, setData] = useState<Payments | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const call = useCallback(async <T,>(path: string, method: "GET" | "POST") => {
    setMessage("");
    try {
      return await apiRequest<T>(path, { method });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
      return null;
    }
  }, []);

  useEffect(() => {
    // Coming back from Stripe: ask Stripe how it went, then show the result.
    const returning = new URLSearchParams(window.location.search).get("stripe") === "return";
    void (async () => {
      const next = await call<Payments>(
        returning ? "/me/restaurant/payments/refresh" : "/me/restaurant/payments",
        returning ? "POST" : "GET",
      );
      if (next) setData(next);
    })();
    if (!returning) return;
    // Stripe can take a little while to approve, so ask again for about half a minute.
    let tries = 0;
    const timer = setInterval(() => {
      void call<Payments>("/me/restaurant/payments/refresh", "POST").then((next) => {
        if (next) setData(next);
        if (next?.canReceivePayouts) clearInterval(timer);
      });
      if (++tries >= 10) clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [call]);

  async function agree() {
    setBusy(true);
    await call("/me/restaurant/commission-policy/accept", "POST");
    const next = await call<Payments>("/me/restaurant/payments", "GET");
    if (next) setData(next);
    setBusy(false);
  }

  async function setUp() {
    setBusy(true);
    const result = await call<{ url: string }>("/me/restaurant/payments/onboarding", "POST");
    if (result?.url) {
      window.location.assign(result.url);
      return;
    }
    setBusy(false);
  }

  if (!data) return <p role="status">{message || "Loading…"}</p>;

  const percent = data.commission.commissionBasisPoints / 100;

  return (
    <div className="space-y-6">
      {message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null}

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">1. Commission terms</h2>
        <p className="mt-2 text-sm">
          Salekfeg keeps <strong>{percent}%</strong> of the food total on each order. The delivery
          fee you set is paid to you in full. You are paid after the customer confirms the food
          arrived, or after a short waiting time if they do not respond, and after our team
          approves the payout.
        </p>
        {data.commission.accepted ? (
          <p role="status" className="mt-3 text-sm font-semibold">You have agreed to these terms.</p>
        ) : (
          <Button className="mt-3" disabled={busy} onClick={agree}>
            I agree to the {percent}% commission
          </Button>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">2. Payout account</h2>
        <p className="mt-2 text-sm">
          Payments are handled by Stripe. You enter your identity and bank details on Stripe&apos;s
          own pages. We never see or store them.
        </p>
        <p className="mt-2 text-sm font-semibold">Status: {STATUS_TEXT[data.stripeStatus]}</p>
        {!data.available ? (
          <p className="mt-2 text-sm">Payout set-up is not switched on yet. Please check back soon.</p>
        ) : !data.approved ? (
          <p className="mt-2 text-sm">Your restaurant must be approved before you can set up payouts.</p>
        ) : !data.countrySupported ? (
          <p className="mt-2 text-sm">Payouts are not available in your country yet.</p>
        ) : !data.commission.accepted ? (
          <p className="mt-2 text-sm">Agree to the commission terms first.</p>
        ) : data.canReceivePayouts ? null : (
          <Button className="mt-3" disabled={busy} onClick={setUp}>
            {data.started ? "Continue payout set-up" : "Set up payouts with Stripe"}
          </Button>
        )}
      </section>
    </div>
  );
}
