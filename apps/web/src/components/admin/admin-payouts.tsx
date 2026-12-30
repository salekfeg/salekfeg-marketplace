"use client";

import { useEffect, useState } from "react";
import { ActionDialog, type DialogSpec } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { PaymentsOverview } from "@/components/admin/payments-overview";
import { apiRequest } from "@/lib/api";
import { formatPence } from "@/lib/format";

type Payout = {
  reference: string;
  restaurantName: string;
  customerName: string;
  foodSubtotalInPence: number;
  deliveryFeeInPence: number;
  commissionPercent: number;
  platformCommissionInPence: number;
  restaurantEarningsInPence: number;
  orderStatus: string;
  paymentStatus: string;
  payoutStatus: string;
  problemNote: string | null;
  connectedAccount: string | null;
  approval: { approvedBy: string; approvedAt: string } | null;
  transfer: { status: string; stripeTransferId: string | null; failureReason: string | null } | null;
  blockers: { code: string; message: string }[];
  canApprove: boolean;
  disputeStatus: "OPEN" | "WON" | "LOST" | null;
  disputeLossPaidBy: "restaurant" | "platform" | null;
  canSettleDispute: boolean;
  canRefund: boolean;
  canPartRefund: boolean;
  refundedInPartInPence: number;
  unfinishedRefund: { amountInPence: number; paidBy: "restaurant" | "platform" } | null;
};

type Payer = "restaurant" | "platform";

const TABS = [
  ["awaiting_approval", "Awaiting payout approval"],
  ["awaiting_confirmation", "Awaiting delivery confirmation"],
  ["approved", "Approved"],
  ["completed", "Completed transfers"],
  ["failed", "Failed transfers"],
  ["cancelled", "Cancelled or refunded"],
] as const;

export function AdminPayouts() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("awaiting_approval");
  const [rows, setRows] = useState<Payout[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<{ spec: DialogSpec; id: number } | null>(null);
  const [done, setDone] = useState("");

  useEffect(() => {
    let stopped = false;
    apiRequest<Payout[]>(`/admin/payouts?tab=${tab}`).then(
      (next) => !stopped && setRows(next),
      (e: Error) => !stopped && setError(e.message),
    );
    return () => {
      stopped = true;
    };
  }, [tab, version]);

  function open(spec: DialogSpec) {
    setError("");
    setDone("");
    setDialog((previous) => ({ spec, id: (previous?.id ?? 0) + 1 }));
  }

  // Sends one admin action. The list is reloaded even after a failure, because part of it may have happened.
  async function send(row: Payout, action: string, body: object | undefined, success: string) {
    try {
      await apiRequest(`/admin/payouts/${encodeURIComponent(row.reference)}/${action}`, {
        method: "POST",
        body,
      });
      setDone(success);
    } finally {
      setVersion((v) => v + 1);
    }
  }

  const approve = (row: Payout) =>
    open({
      title: `Pay ${row.restaurantName}`,
      description: `Order ${row.reference}. The money goes to the restaurant’s Stripe balance and reaches their bank on their payout schedule.`,
      confirmLabel: "Approve payout",
      summary: () => [
        ["Restaurant receives", formatPence(row.restaurantEarningsInPence)],
        ["Salekfeg commission", formatPence(row.platformCommissionInPence)],
      ],
      onConfirm: () => send(row, "approve", undefined, `Payout approved for ${row.reference}.`),
    });

  const refund = (row: Payout, from: Payer) =>
    open({
      title: "Refund the whole order",
      description: `Order ${row.reference}. The customer gets back everything not already refunded. This cannot be undone.`,
      confirmLabel: "Refund customer",
      destructive: true,
      fields: [{ name: "note", label: "Reason", kind: "text", placeholder: "What went wrong?" }],
      summary: () =>
        from === "restaurant"
          ? [[`Taken back from ${row.restaurantName}`, formatPence(row.restaurantEarningsInPence)]]
          : [[`Taken from ${row.restaurantName}`, formatPence(0)]],
      onConfirm: ({ note }) =>
        send(row, "refund", { from, note: note.trim() }, `Order ${row.reference} refunded.`),
    });

  // The same sum the server does: commission is given back on the refunded food.
  const shares = (row: Payout, from: Payer, pence: number): [string, string][] => {
    const commission = Math.floor((pence * Math.round(row.commissionPercent * 100) + 5000) / 10000);
    const restaurant = from === "restaurant" ? pence - commission : 0;
    return [
      ["Customer gets back", formatPence(pence)],
      [`${row.restaurantName} pays`, formatPence(restaurant)],
      ["Salekfeg covers", formatPence(pence - restaurant)],
    ];
  };

  // `pending` is set when finishing a refund that was interrupted, so its amount cannot change.
  const partRefund = (row: Payout, from: Payer, pending?: number) =>
    open({
      title: pending === undefined ? "Part refund" : `Finish refund of ${formatPence(pending)}`,
      description: `Order ${row.reference}, paid by ${from === "restaurant" ? row.restaurantName : "Salekfeg"}. This cannot be undone.`,
      confirmLabel: pending === undefined ? "Send refund" : "Finish refund",
      destructive: true,
      fields: [
        ...(pending === undefined
          ? [{ name: "amount", label: "Amount", kind: "money" as const, placeholder: "5.00" }]
          : []),
        { name: "note", label: "Reason", kind: "text", placeholder: "For example, one dish was missing" },
      ],
      summary: (values) => {
        const pence = pending ?? Math.round(Number(values.amount) * 100);
        return pence > 0 ? shares(row, from, pence) : [];
      },
      onConfirm: ({ amount, note }) => {
        const amountInPence = pending ?? Math.round(Number(amount) * 100);
        return send(
          row,
          "part-refund",
          { amountInPence, from, note: note.trim() },
          `${formatPence(amountInPence)} refunded on ${row.reference}.`,
        );
      },
    });

  const settleDispute = (row: Payout, from: Payer) =>
    open({
      title: from === "restaurant" ? "Recover from the restaurant" : "Salekfeg covers the loss",
      description: `Order ${row.reference}. The bank has already given the customer the money back, so nothing is refunded here.`,
      confirmLabel: from === "restaurant" ? "Take money back" : "Record decision",
      destructive: true,
      fields: [{ name: "note", label: "Reason", kind: "text" }],
      summary: () => [
        [`Taken back from ${row.restaurantName}`, formatPence(from === "restaurant" ? row.restaurantEarningsInPence : 0)],
      ],
      onConfirm: ({ note }) =>
        send(row, "dispute-loss", { from, note: note.trim() }, `Dispute loss settled on ${row.reference}.`),
    });

  const clearProblem = (row: Payout) =>
    open({
      title: "Settle the problem",
      description: `Order ${row.reference}. Once settled, the payout can go ahead.`,
      confirmLabel: "Mark as settled",
      fields: [{ name: "note", label: "How was it settled?", kind: "text" }],
      onConfirm: ({ note }) =>
        send(row, "clear-problem", { note: note.trim() }, `Problem settled on ${row.reference}.`),
    });

  return (
    <div className="space-y-6">
      <PaymentsOverview />
      <h2 className="text-xl font-semibold">Payouts</h2>
      <select
        aria-label="Payout list"
        className="rounded-lg border border-border bg-background px-3 py-2"
        value={tab}
        onChange={(e) => {
          setRows(null);
          setTab(e.target.value as typeof tab);
        }}
      >
        {TABS.map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {done ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm font-semibold">{done}</p> : null}
      {dialog ? <ActionDialog key={dialog.id} spec={dialog.spec} onClose={() => setDialog(null)} /> : null}
      {rows === null ? (
        <p role="status">Loading…</p>
      ) : rows.length === 0 ? (
        <p>Nothing here.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.reference} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="text-lg font-semibold">{row.restaurantName}</p>
                  <p className="text-sm tracking-wide text-muted-foreground">
                    {row.reference} · {row.customerName}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-sm text-muted-foreground">Restaurant gets</p>
                  <p className="text-2xl font-semibold tabular-nums">{formatPence(row.restaurantEarningsInPence)}</p>
                </div>
              </div>
              <dl className="my-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[
                  ["Food", formatPence(row.foodSubtotalInPence)],
                  [`Commission (${row.commissionPercent}%)`, formatPence(row.platformCommissionInPence)],
                  ["Delivery fee", formatPence(row.deliveryFeeInPence)],
                  ["Order", row.orderStatus],
                  ["Payment", row.paymentStatus],
                  ["Payout", row.payoutStatus],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-sm font-medium">{value.replaceAll("_", " ")}</dd>
                  </div>
                ))}
              </dl>
              <p className="mb-2 break-all text-xs text-muted-foreground">
                Stripe account: {row.connectedAccount ?? "none"}
              </p>
              {row.disputeStatus ? (
                <p className={`text-sm font-semibold ${row.disputeStatus === "WON" ? "" : "text-destructive"}`}>
                  {{ OPEN: "Dispute open: waiting for the bank", WON: "Dispute won", LOST: "Dispute lost" }[row.disputeStatus]}
                </p>
              ) : null}
              {row.disputeLossPaidBy ? (
                <p className="text-sm">
                  {row.disputeLossPaidBy === "restaurant"
                    ? "Loss recovered from the restaurant"
                    : "Loss covered by Salekfeg"}
                </p>
              ) : null}
              {row.refundedInPartInPence > 0 ? (
                <p className="text-sm">Part refunded: {formatPence(row.refundedInPartInPence)}</p>
              ) : null}
              {row.approval ? (
                <p className="text-sm">
                  Approved by {row.approval.approvedBy} on {new Date(row.approval.approvedAt).toLocaleString("en-GB")}
                </p>
              ) : null}
              {row.transfer ? (
                <p className="text-sm">
                  Transfer {row.transfer.status} {row.transfer.stripeTransferId ?? ""}
                  {row.transfer.failureReason ? ` · ${row.transfer.failureReason}` : ""}
                </p>
              ) : null}
              {row.problemNote ? (
                <p role="status" className="text-sm font-semibold">Problem: {row.problemNote}</p>
              ) : null}
              {!row.canApprove && ["awaiting_approval", "failed", "approved"].includes(tab) ? (
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {row.blockers.map((b) => <li key={b.code}>{b.message}</li>)}
                </ul>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-4">
                {row.canApprove && ["awaiting_approval", "failed", "approved"].includes(tab) ? (
                  <Button onClick={() => approve(row)}>
                    {tab === "approved" ? "Check and finish payout" : "Approve payout"}
                  </Button>
                ) : null}
                {row.canSettleDispute ? (
                  <>
                    <Button onClick={() => settleDispute(row, "restaurant")}>Recover from restaurant</Button>
                    <Button onClick={() => settleDispute(row, "platform")}>Salekfeg covers it</Button>
                  </>
                ) : null}
                {row.canRefund ? (
                  <>
                    <Button onClick={() => refund(row, "restaurant")}>Refund, restaurant pays</Button>
                    <Button onClick={() => refund(row, "platform")}>Refund, Salekfeg pays</Button>
                  </>
                ) : null}
                {row.unfinishedRefund ? (
                  <Button
                    onClick={() =>
                      partRefund(row, row.unfinishedRefund!.paidBy, row.unfinishedRefund!.amountInPence)
                    }
                  >
                    Finish refund of {formatPence(row.unfinishedRefund.amountInPence)}
                  </Button>
                ) : row.canPartRefund ? (
                  <>
                    <Button onClick={() => partRefund(row, "restaurant")}>Part refund, restaurant pays</Button>
                    <Button onClick={() => partRefund(row, "platform")}>Part refund, Salekfeg pays</Button>
                  </>
                ) : null}
                {row.problemNote ? (
                  <Button onClick={() => clearProblem(row)}>Problem settled</Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
