"use client";

import { useEffect, useState } from "react";
import { useActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import { formatPence } from "@/lib/format";

type Order = {
  reference: string;
  restaurantName: string;
  status: string;
  statusLabel: string;
  statusReason: string | null;
  paymentStatus: string;
  paymentProvider: string | null;
  paymentReference: string | null;
  refundOwed: boolean;
  contact: { name: string; phone: string };
  totals: { totalInPence: number };
  createdAt: string;
};

const CANCELLABLE = ["PLACED", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_DELIVERY"];
const STATUSES = [
  "PENDING_PAYMENT", "PLACED", "ACCEPTED", "PREPARING", "READY",
  "OUT_FOR_DELIVERY", "COMPLETED", "REJECTED", "CANCELLED", "EXPIRED",
];

export function AdminOrders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const { open, dialog } = useActionDialog();

  useEffect(() => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (/^[A-Za-z0-9-]{1,12}$/.test(search)) params.set("search", search);
    let stopped = false;
    apiRequest<Order[]>(`/admin/orders?${params}`).then(
      (next) => !stopped && setOrders(next),
      (e: Error) => !stopped && setError(e.message),
    );
    return () => {
      stopped = true;
    };
  }, [status, search, version]);

  async function act(reference: string, action: string, body?: Record<string, unknown>) {
    setError("");
    try {
      await apiRequest(`/admin/orders/${encodeURIComponent(reference)}/${action}`, {
        method: "POST",
        body,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  const cancel = (reference: string) =>
    open({
      title: "Cancel and refund",
      description: `Order ${reference} will be cancelled and the customer’s payment refunded. This cannot be undone.`,
      confirmLabel: "Cancel and refund",
      dismissLabel: "Keep order",
      destructive: true,
      fields: [{ name: "reason", label: "Reason (the customer sees this)", kind: "text" }],
      onConfirm: async ({ reason }) => {
        try {
          await apiRequest(`/admin/orders/${encodeURIComponent(reference)}/cancel`, {
            method: "POST",
            body: { reason: reason.trim() },
          });
        } finally {
          setVersion((v) => v + 1);
        }
      },
    });

  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex flex-wrap gap-3">
        <select aria-label="Status" className="rounded-lg border border-border bg-background px-3 py-2"
          value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input aria-label="Search by reference" placeholder="Search reference, e.g. SF-AB12"
          className="rounded-lg border border-border bg-background px-3 py-2"
          value={search} onChange={(e) => setSearch(e.target.value.trim())} maxLength={12} />
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {orders === null ? <p role="status">Loading…</p> : orders.length === 0 ? <p>No orders found.</p> : (
        <ul className="space-y-3">
          {orders.map((o) => (
            <li key={o.reference} className="rounded-2xl border border-border bg-card p-4">
              <p className="font-semibold">
                {o.reference} · {o.restaurantName} · {formatPence(o.totals.totalInPence)}
              </p>
              <p className="text-sm">
                {o.status} · payment {o.paymentStatus} · {o.contact.name}, {o.contact.phone}
              </p>
              <p className="text-sm text-muted-foreground">
                {new Date(o.createdAt).toLocaleString("en-GB")} · {o.paymentProvider ?? "no provider"}{" "}
                {o.paymentReference ?? ""}
              </p>
              {o.statusReason ? <p className="text-sm">Reason: {o.statusReason}</p> : null}
              {o.refundOwed ? (
                <p role="status" className="text-sm font-semibold">A refund is still owed on this order.</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {CANCELLABLE.includes(o.status) ? (
                  <Button onClick={() => cancel(o.reference)}>Cancel and refund</Button>
                ) : null}
                {o.refundOwed ? (
                  <Button onClick={() => act(o.reference, "retry-refund")}>Retry refund</Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
