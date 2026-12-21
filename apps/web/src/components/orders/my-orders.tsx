"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { formatPence } from "@/lib/format";
import { cancelOrder, listOrders, type Order } from "@/lib/orders-api";

export function MyOrders() {
  const { status } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [returned, setReturned] = useState<string | null>(null);

  // Reloads every 30 seconds so status changes appear.
  useEffect(() => {
    if (status !== "authenticated") return;
    let stopped = false;
    // Coming back from the payment page: check more often until the payment shows up.
    const payment = new URLSearchParams(window.location.search).get("payment");
    const load = () =>
      listOrders().then(
        (next) => {
          if (stopped) return;
          setOrders(next);
          setReturned(payment);
        },
        () => !stopped && setError("We could not load your orders. Please try again."),
      );
    void load();
    const timer = setInterval(load, payment === "success" ? 5_000 : 30_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [status, version]);

  async function cancel(reference: string) {
    if (!window.confirm("Cancel this order?")) return;
    setError("");
    try {
      await cancelOrder(reference);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  if (status === "anonymous") {
    return <Link href="/login" className="underline">Log in to see your orders</Link>;
  }

  return (
    <>
      {returned === "success" ? (
        <p role="status" className="mb-4 text-sm font-semibold">
          Thank you. We are confirming your payment. This page updates by itself.
        </p>
      ) : null}
      {returned === "cancelled" ? (
        <p role="status" className="mb-4 text-sm font-semibold">
          Payment was cancelled, so no order was placed.
        </p>
      ) : null}
      {error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      {orders === null ? (
        <p>Loading…</p>
      ) : orders.length === 0 ? (
        <p>You have no orders yet.</p>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li key={order.reference} className="rounded-2xl border border-border bg-card p-4">
              <p className="font-semibold">{order.restaurantName}</p>
              <p className="text-sm">
                {order.reference} · {formatPence(order.totals.totalInPence)} · {order.statusLabel}
              </p>
              {order.statusReason ? <p className="text-sm">{order.statusReason}</p> : null}
              {order.status === "PLACED" ? (
                <Button className="mt-2" onClick={() => cancel(order.reference)}>Cancel order</Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
