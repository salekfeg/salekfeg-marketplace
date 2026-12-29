"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import { formatPence } from "@/lib/format";

type Money = { count: number; amountInPence: number };
type Overview = {
  paymentsCollected: Money;
  refunds: Money;
  platformCommission: { paidOutInPence: number; pendingInPence: number };
  serviceFees: { amountInPence: number };
  restaurantEarnings: { paidOutInPence: number; pendingInPence: number };
  pendingPayouts: Money & {
    awaitingConfirmation: number;
    awaitingApproval: number;
    approved: number;
    failed: number;
  };
  transfers: { completed: Money; failed: Money; reversed: Money };
  disputes: Money;
};

const RANGES = [
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["90d", "Last 90 days"],
  ["all", "All time"],
] as const;

function Card({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{title}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {note ? <p className="mt-1 text-xs">{note}</p> : null}
    </div>
  );
}

export function PaymentsOverview() {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("30d");
  const [data, setData] = useState<Record<string, Overview> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    apiRequest<{ currencies: Record<string, Overview> }>(`/admin/payouts/overview?range=${range}`).then(
      (next) => !stopped && setData(next.currencies),
      (e: Error) => !stopped && setError(e.message),
    );
    return () => {
      stopped = true;
    };
  }, [range]);

  return (
    <section aria-labelledby="overview-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="overview-heading" className="text-xl font-semibold">Payments overview</h2>
        <select
          aria-label="Period"
          className="rounded-lg border border-border bg-background px-3 py-2"
          value={range}
          onChange={(e) => {
            setData(null);
            setRange(e.target.value as typeof range);
          }}
        >
          {RANGES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {data === null ? (
        <p role="status">Loading…</p>
      ) : (
        Object.entries(data).map(([currency, o]) => (
          <div key={currency} className="space-y-2">
            <p className="text-sm font-semibold">{currency}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card title="Payments collected" value={formatPence(o.paymentsCollected.amountInPence)} note={`${o.paymentsCollected.count} payments`} />
              <Card title="Platform commission" value={formatPence(o.platformCommission.paidOutInPence + o.platformCommission.pendingInPence)} note={`${formatPence(o.platformCommission.paidOutInPence)} on paid-out orders, ${formatPence(o.platformCommission.pendingInPence)} still pending`} />
              <Card title="Restaurant earnings" value={formatPence(o.restaurantEarnings.paidOutInPence + o.restaurantEarnings.pendingInPence)} note={`${formatPence(o.restaurantEarnings.paidOutInPence)} paid, ${formatPence(o.restaurantEarnings.pendingInPence)} owed`} />
              <Card title="Pending restaurant payouts" value={formatPence(o.pendingPayouts.amountInPence)} note={`${o.pendingPayouts.count} orders: ${o.pendingPayouts.awaitingConfirmation} awaiting confirmation, ${o.pendingPayouts.awaitingApproval} awaiting approval, ${o.pendingPayouts.approved} approved, ${o.pendingPayouts.failed} failed`} />
              <Card title="Completed transfers" value={formatPence(o.transfers.completed.amountInPence)} note={`${o.transfers.completed.count} transfers`} />
              <Card title="Failed transfers" value={formatPence(o.transfers.failed.amountInPence)} note={`${o.transfers.failed.count} failed, ${o.transfers.reversed.count} reversed`} />
              <Card title="Refunds" value={formatPence(o.refunds.amountInPence)} note={`${o.refunds.count} refunds`} />
              <Card title="Disputed payments" value={formatPence(o.disputes.amountInPence)} note={`${o.disputes.count} disputes`} />
            </div>
            {o.serviceFees.amountInPence > 0 ? (
              <p className="text-sm">Service fees on paid orders: {formatPence(o.serviceFees.amountInPence)}</p>
            ) : null}
          </div>
        ))
      )}
    </section>
  );
}
