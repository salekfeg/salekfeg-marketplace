"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Store } from "lucide-react";
import { useActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { formatPence } from "@/lib/format";
import {
  cancelOrder,
  confirmReceived,
  listOrders,
  reportProblem,
  resumePayment,
  type Order,
} from "@/lib/orders-api";

export function MyOrders() {
  const { status } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const { open, dialog } = useActionDialog();
  const [returned, setReturned] = useState<string | null>(null);
  // The order the customer has just paid for, taken from the address Stripe sent them back to.
  const [paidReference, setPaidReference] = useState<string | null>(null);

  // Reloads every 30 seconds so status changes appear.
  useEffect(() => {
    if (status !== "authenticated") return;
    let stopped = false;
    // Coming back from the payment page: check more often until the payment shows up.
    const query = new URLSearchParams(window.location.search);
    const payment = query.get("payment");
    const reference = query.get("order");
    const load = () =>
      listOrders().then(
        (next) => {
          if (stopped) return;
          setOrders(next);
          setReturned(payment);
          setPaidReference(payment === "success" ? reference : null);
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

  // Sends one action from a window. The list reloads whether or not it worked.
  async function send(action: () => Promise<unknown>) {
    try {
      await action();
    } finally {
      setVersion((v) => v + 1);
    }
  }

  const cancel = (reference: string) =>
    open({
      title: "Cancel this order?",
      description: `Order ${reference} will be cancelled and your payment refunded.`,
      confirmLabel: "Cancel order",
      dismissLabel: "Keep order",
      destructive: true,
      onConfirm: () => send(() => cancelOrder(reference)),
    });

  async function continuePayment(reference: string) {
    setError("");
    try {
      const resumed = await resumePayment(reference);
      if (resumed.checkoutUrl) {
        window.location.assign(resumed.checkoutUrl);
        return;
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  async function received(reference: string) {
    setError("");
    try {
      await confirmReceived(reference);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  const problem = (reference: string) =>
    open({
      title: "Report a problem",
      description: `Tell us what went wrong with order ${reference}. Our team will look into it.`,
      confirmLabel: "Send report",
      fields: [{ name: "note", label: "What happened?", kind: "text", maxLength: 500 }],
      onConfirm: ({ note }) => send(() => reportProblem(reference, note.trim())),
    });

  if (status === "anonymous") {
    return <Link href="/login" className="underline">Log in to see your orders</Link>;
  }

  // True until Stripe's confirmation reaches us.
  const confirming = (order: Order) =>
    order.status === "PENDING_PAYMENT" && order.reference === paidReference;

  return (
    <>
      {dialog}
      {returned === "success" && (!paidReference || orders?.some(confirming)) ? (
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
            <li key={order.reference} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="flex items-center gap-2 text-lg font-semibold">
                    <Store aria-hidden="true" className="size-5 shrink-0" />
                    {order.restaurantName}
                  </p>
                  <p className="mt-1 text-sm tracking-wide text-muted-foreground">{order.reference}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-2xl font-semibold tabular-nums">{formatPence(order.totals.totalInPence)}</p>
                  <p className="mt-1 inline-block rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium">
                    {confirming(order) ? "Confirming your payment" : order.statusLabel}
                  </p>
                </div>
              </div>
              {order.paymentStatus === "REFUNDED" && order.status === "COMPLETED" ? (
                <p className="mt-1 text-sm font-semibold">This order was refunded in full.</p>
              ) : order.refundedInPartInPence > 0 ? (
                <p className="mt-1 text-sm font-semibold">
                  {formatPence(order.refundedInPartInPence)} of this order was refunded to you.
                </p>
              ) : null}
              {order.statusReason ? <p className="text-sm">{order.statusReason}</p> : null}
              {order.status === "COMPLETED" && order.receivedConfirmedAt ? (
                <p className="mt-1 text-sm">Thank you for confirming you received this order.</p>
              ) : null}
              {order.status === "COMPLETED" && order.problemReportedAt ? (
                <p className="mt-1 text-sm">You reported a problem. Our team will be in touch.</p>
              ) : null}
              {order.status === "COMPLETED" && !order.receivedConfirmedAt && !order.problemReportedAt ? (
                <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-4">
                  <Button onClick={() => received(order.reference)}>I received my order</Button>
                  <Button onClick={() => problem(order.reference)}>Report a problem</Button>
                </div>
              ) : null}
              {order.status === "PENDING_PAYMENT" && !confirming(order) ? (
                <Button className="mt-4" onClick={() => continuePayment(order.reference)}>
                  Continue to payment
                </Button>
              ) : null}
              {order.status === "PLACED" ? (
                <Button className="mt-4" onClick={() => cancel(order.reference)}>Cancel order</Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
