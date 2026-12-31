"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useActionDialog } from "@/components/ui/action-dialog";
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
  const { open, dialog } = useActionDialog();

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

  async function send(reference: string, action: string, body?: Record<string, unknown>) {
    try {
      await apiRequest(`${base}/${encodeURIComponent(reference)}/${action}`, { method: "POST", body });
    } finally {
      setVersion((v) => v + 1);
    }
  }

  const quote = (reference: string, hasIngredients: boolean) =>
    open({
      title: "Accept and set price",
      description: `Booking ${reference}. The customer then approves the total.`,
      confirmLabel: "Send price",
      fields: [
        { name: "price", label: "Your cooking price", kind: "money", placeholder: "250" },
        ...(hasIngredients
          ? []
          : [{ name: "ingredients", label: "Cost of ingredients you will buy", kind: "money" as const, placeholder: "60" }]),
      ],
      onConfirm: async ({ price, ingredients }) => {
        const pounds = Number(price);
        if (!(pounds >= 1 && pounds <= 5000)) throw new Error("Enter a price from £1 to £5,000.");
        const extra = Number(ingredients ?? 0);
        if (!hasIngredients && !(extra >= 1 && extra <= 5000))
          throw new Error("Enter an ingredients cost from £1 to £5,000.");
        await send(reference, "quote", {
          priceInPence: Math.round(pounds * 100),
          ...(hasIngredients ? {} : { ingredientsInPence: Math.round(extra * 100) }),
        });
      },
    });

  const decline = (reference: string) =>
    open({
      title: "Decline this booking",
      description: `Booking ${reference} will be turned down.`,
      confirmLabel: "Decline booking",
      dismissLabel: "Go back",
      destructive: true,
      fields: [{ name: "reason", label: "Reason (the customer sees this)", kind: "text" }],
      onConfirm: ({ reason }) => send(reference, "decline", { reason: reason.trim() }),
    });

  const cancel = (reference: string) =>
    open({
      title: "Cancel this booking?",
      description: `Booking ${reference} will be cancelled.`,
      confirmLabel: "Cancel booking",
      dismissLabel: "Keep booking",
      destructive: true,
      onConfirm: () => send(reference, "cancel"),
    });

  if (status === "anonymous") return <Link href="/login" className="underline">Log in first</Link>;

  return (
    <>
      {dialog}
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
              <p className="text-sm font-medium">
                {b.hasIngredients
                  ? "Ingredients: provided by the customer"
                  : "Ingredients: to be bought by the chef"}
              </p>
              {b.priceInPence ? (
                <p className="text-sm">
                  Total: {formatPence(b.priceInPence)}
                  {b.ingredientsInPence > 0
                    ? ` (cooking ${formatPence(b.priceInPence - b.ingredientsInPence)}, ingredients ${formatPence(b.ingredientsInPence)})`
                    : ""}
                </p>
              ) : null}
              <p className="text-sm">
                {[b.addressLine, b.postcode].filter(Boolean).join(", ")}
                {b.customerPhone ? ` · ${b.customerPhone}` : ""}
              </p>
              {b.note ? <p className="text-sm">Note: {b.note}</p> : null}
              {b.declineReason ? <p className="text-sm">Reason: {b.declineReason}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {as === "chef" && b.status === "REQUESTED" ? (
                  <>
                    <Button onClick={() => quote(b.reference, b.hasIngredients)}>Accept and set price</Button>
                    <Button onClick={() => decline(b.reference)}>Decline</Button>
                  </>
                ) : null}
                {as === "customer" && b.status === "QUOTED" ? (
                  <Button onClick={() => act(b.reference, "approve")}>Approve price</Button>
                ) : null}
                {OPEN.includes(b.status) ? (
                  <Button
                    onClick={() => cancel(b.reference)}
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
