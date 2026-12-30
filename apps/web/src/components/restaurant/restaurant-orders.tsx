"use client";

import { useEffect, useState } from "react";
import { useActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import { formatPence } from "@/lib/format";

type Order = {
  reference: string;
  status: string;
  fulfilment: "COLLECTION" | "DELIVERY";
  contact: { name: string; phone: string };
  delivery: { addressLine: string | null; city: string | null; postcode: string | null } | null;
  note: string | null;
  totals: { totalInPence: number };
  statusReason: string | null;
  items: { name: string; quantity: number; allergenLabels: string[] }[];
  acceptBy: string | null;
  allowedMoves: string[];
};

const STATUS: Record<string, string> = {
  PLACED: "New order",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  READY: "Ready",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled by customer or support",
  EXPIRED: "Not accepted in time",
};

const ACTION: Record<string, string> = {
  ACCEPTED: "Accept",
  PREPARING: "Start preparing",
  READY: "Mark as ready",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Complete",
  REJECTED: "Reject",
};

export function RestaurantOrders() {
  const [view, setView] = useState<"active" | "past">("active");
  const [data, setData] = useState<{ view: string; orders: Order[]; at: number } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const { open, dialog } = useActionDialog();

  // New orders must be noticed quickly, so the list reloads every 15 seconds.
  useEffect(() => {
    let stopped = false;
    const load = () =>
      apiRequest<Order[]>(`/me/restaurant/orders?view=${view}`).then(
        (orders) => {
          if (stopped) return;
          setData({ view, orders, at: Date.now() });
          setLoadError("");
        },
        (error: Error) => !stopped && setLoadError(error.message),
      );
    void load();
    const timer = setInterval(load, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [view, version]);

  async function move(reference: string, status: string) {
    if (status === "REJECTED") return reject(reference);
    setBusy(true);
    setActionError("");
    try {
      await apiRequest(`/me/restaurant/orders/${encodeURIComponent(reference)}/status`, {
        method: "POST",
        body: { status },
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Something went wrong.");
    }
    setBusy(false);
    setVersion((v) => v + 1);
  }

  function reject(reference: string) {
    open({
      title: "Reject this order",
      description: `Order ${reference} will be turned down and the customer refunded.`,
      confirmLabel: "Reject order",
      dismissLabel: "Keep order",
      destructive: true,
      fields: [{ name: "reason", label: "Reason (the customer sees this)", kind: "text" }],
      onConfirm: async ({ reason }) => {
        try {
          await apiRequest(`/me/restaurant/orders/${encodeURIComponent(reference)}/status`, {
            method: "POST",
            body: { status: "REJECTED", reason: reason.trim() },
          });
        } finally {
          setVersion((v) => v + 1);
        }
      },
    });
  }

  const current = data?.view === view ? data : null;

  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex gap-2">
        <Button disabled={view === "active"} onClick={() => setView("active")}>Current orders</Button>
        <Button disabled={view === "past"} onClick={() => setView("past")}>Past orders</Button>
      </div>
      {actionError ? <p role="alert" className="text-sm text-destructive">{actionError}</p> : null}
      {loadError ? <p role="alert" className="text-sm text-destructive">{loadError}</p> : null}
      {!current ? (
        loadError ? null : <p role="status">Loading…</p>
      ) : current.orders.length === 0 ? (
        <p>No orders here yet.</p>
      ) : (
        current.orders.map((order) => (
          <article key={order.reference} className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-semibold">
              {STATUS[order.status] ?? order.status} · {order.reference} ·{" "}
              {formatPence(order.totals.totalInPence)}
            </h2>
            {order.acceptBy ? (
              <p className="text-sm font-semibold">
                Accept within{" "}
                {Math.max(0, Math.ceil((Date.parse(order.acceptBy) - current.at) / 60_000))} min
              </p>
            ) : null}
            <ul className="mt-2">
              {order.items.map((item, index) => (
                <li key={index}>
                  {item.quantity} × {item.name}
                  <span className="text-sm text-muted-foreground">
                    {" "}(Allergens: {item.allergenLabels.join(", ") || "none declared"})
                  </span>
                </li>
              ))}
            </ul>
            {order.note ? <p className="mt-2 text-sm font-semibold">Note: {order.note}</p> : null}
            <p className="mt-2 text-sm">
              {order.fulfilment === "DELIVERY" ? "Delivery" : "Collection"} · {order.contact.name} ·{" "}
              {order.contact.phone}
            </p>
            {order.delivery ? (
              <p className="text-sm">
                {[order.delivery.addressLine, order.delivery.city, order.delivery.postcode]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            ) : null}
            {order.statusReason ? <p className="text-sm">{order.statusReason}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {order.allowedMoves.map((status) => (
                <Button key={status} disabled={busy} onClick={() => move(order.reference, status)}>
                  {ACTION[status] ?? status}
                </Button>
              ))}
            </div>
          </article>
        ))
      )}
    </div>
  );
}
