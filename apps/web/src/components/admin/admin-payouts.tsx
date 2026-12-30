"use client";

import { useEffect, useState } from "react";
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
  canRefund: boolean;
  canPartRefund: boolean;
  refundedInPartInPence: number;
  unfinishedRefund: { amountInPence: number; paidBy: "restaurant" | "platform" } | null;
};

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

  async function approve(row: Payout) {
    const ok = window.confirm(
      `Send ${formatPence(row.restaurantEarningsInPence)} to ${row.restaurantName} for order ${row.reference}?\n\n` +
        "This moves the money to the restaurant's Stripe balance. It cannot be undone from here.",
    );
    if (!ok) return;
    setError("");
    try {
      await apiRequest(`/admin/payouts/${encodeURIComponent(row.reference)}/approve`, { method: "POST" });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  async function refund(row: Payout, from: "restaurant" | "platform") {
    const who =
      from === "restaurant"
        ? `${formatPence(row.restaurantEarningsInPence)} will be taken back from ${row.restaurantName}.`
        : `${row.restaurantName} keeps its money and Salekfeg pays the whole refund.`;
    const note = window
      .prompt(
        `Refund the customer in full for order ${row.reference}. ${who}\n\nThis cannot be undone. Type the reason to continue.`,
      )
      ?.trim();
    if (!note) return;
    setError("");
    try {
      await apiRequest(`/admin/payouts/${encodeURIComponent(row.reference)}/refund`, {
        method: "POST",
        body: { from, note },
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  async function partRefund(row: Payout, from: "restaurant" | "platform", pending?: number) {
    let amountInPence = pending;
    if (amountInPence === undefined) {
      const typed = window
        .prompt(`How much should the customer get back for order ${row.reference}? Type pounds, for example 5.00`)
        ?.trim();
      if (!typed) return;
      if (!/^\d+(\.\d{1,2})?$/.test(typed)) {
        setError("Type the amount in pounds, for example 5.00");
        return;
      }
      amountInPence = Math.round(Number(typed) * 100);
    }
    const who = from === "restaurant" ? row.restaurantName : "Salekfeg";
    const note = window
      .prompt(`Refund ${formatPence(amountInPence)}, paid by ${who}. This cannot be undone. Type the reason to continue.`)
      ?.trim();
    if (!note) return;
    setError("");
    try {
      await apiRequest(`/admin/payouts/${encodeURIComponent(row.reference)}/part-refund`, {
        method: "POST",
        body: { amountInPence, from, note },
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

  async function clearProblem(row: Payout) {
    const note = window.prompt("How was the problem settled? This is recorded.")?.trim();
    if (!note) return;
    setError("");
    try {
      await apiRequest(`/admin/payouts/${encodeURIComponent(row.reference)}/clear-problem`, {
        method: "POST",
        body: { note },
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
    setVersion((v) => v + 1);
  }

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
      {rows === null ? (
        <p role="status">Loading…</p>
      ) : rows.length === 0 ? (
        <p>Nothing here.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.reference} className="rounded-2xl border border-border bg-card p-4">
              <p className="font-semibold">
                {row.reference} · {row.restaurantName} · pay {formatPence(row.restaurantEarningsInPence)}
              </p>
              <p className="text-sm">
                Customer {row.customerName} · food {formatPence(row.foodSubtotalInPence)} · commission{" "}
                {row.commissionPercent}% ({formatPence(row.platformCommissionInPence)}) · delivery fee{" "}
                {formatPence(row.deliveryFeeInPence)}
              </p>
              <p className="text-sm">
                Order {row.orderStatus} · payment {row.paymentStatus} · payout {row.payoutStatus} · Stripe account{" "}
                {row.connectedAccount ?? "none"}
              </p>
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
              <div className="mt-2 flex flex-wrap gap-2">
                {row.canApprove && ["awaiting_approval", "failed", "approved"].includes(tab) ? (
                  <Button onClick={() => approve(row)}>
                    {tab === "approved" ? "Check and finish payout" : "Approve payout"}
                  </Button>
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
