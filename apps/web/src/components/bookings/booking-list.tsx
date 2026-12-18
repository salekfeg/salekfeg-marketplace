"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import { BOOKING_STATUS, type Booking } from "@/lib/bookings-api";
import { formatPence } from "@/lib/format";

const OPEN = ["REQUESTED", "QUOTED", "AWAITING_PAYMENT"];

// One list for both sides. The chef sees the quote, decline and cancel buttons.
export function BookingList({ as }: { as: "customer" | "chef" }) {
  const { status } = useAuth();
  const base = as === "chef" ? "/me/chef/bookings" : "/bookings";
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (status !== "authenticated") return;
    let stopped = false;
    const load = () =>
      apiRequest<Booking[]>(base).then(
        (next) => !stopped && setBookings(next),
        (e: Error) => !stopped && setError(e.message),
      );
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [status, base, version]);

  async function act(reference: string, action: string, body?: Record<string, unknown>) {
    setError("");
    try {
      await apiRequest(`${base}/${encodeURIComponent(reference)}/${action}`, { method: "POST", body });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  function quote(reference: string) {
    const answer = window.prompt("Final price for the whole booking, in pounds (for example 250):");
    const pounds = Number(answer);
    if (!answer || !(pounds >= 1 && pounds <= 5000)) return;
    void act(reference, "quote", { priceInPence: Math.round(pounds * 100) });
  }

  function decline(reference: string) {
    const reason = window.prompt("Why are you declining? The customer will see this.")?.trim();
    if (reason) void act(reference, "decline", { reason });
  }

  if (status === "anonymous") return <Link href="/login" className="underline">Log in first</Link>;

  return (
    <>
      {error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      {bookings === null ? (
        <p role="status">Loading…</p>
      ) : bookings.length === 0 ? (
        <p>No bookings yet.</p>
      ) : (
        <ul className="space-y-3">
          {bookings.map((b) => (
            <li key={b.reference} className="rounded-2xl border border-border bg-card p-4">
              <p className="font-semibold">
                {as === "chef" ? b.customerName : b.chefName} · {b.packageName}
              </p>
              <p className="text-sm">
                {b.reference} · {b.date} at {b.time} · {b.guests} guests · {BOOKING_STATUS[b.status]}
              </p>
              {b.priceInPence ? <p className="text-sm">Price: {formatPence(b.priceInPence)}</p> : null}
              <p className="text-sm">
                {[b.addressLine, b.postcode].filter(Boolean).join(", ")}
                {b.customerPhone ? ` · ${b.customerPhone}` : ""}
              </p>
              {b.note ? <p className="text-sm">Note: {b.note}</p> : null}
              {b.declineReason ? <p className="text-sm">Reason: {b.declineReason}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {as === "chef" && b.status === "REQUESTED" ? (
                  <>
                    <Button onClick={() => quote(b.reference)}>Accept and set price</Button>
                    <Button onClick={() => decline(b.reference)}>Decline</Button>
                  </>
                ) : null}
                {as === "customer" && b.status === "QUOTED" ? (
                  <Button onClick={() => act(b.reference, "approve")}>Approve price</Button>
                ) : null}
                {OPEN.includes(b.status) ? (
                  <Button
                    onClick={() => window.confirm("Cancel this booking?") && act(b.reference, "cancel")}
                  >
                    Cancel booking
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
