"use client";

import { useEffect, useState } from "react";
import { useActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import { formatPence } from "@/lib/format";

type Row = {
  reference: string;
  chefName: string;
  customerName: string;
  totalInPence: number;
  chefEarningsInPence: number;
  payoutStatus: string;
  status: string;
  problemNote: string | null;
  canApprove: boolean;
  canCancel: boolean;
};

export function AdminBookingPayouts() {
  const [rows, setRows] = useState<Row[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const { open, dialog } = useActionDialog();

  useEffect(() => {
    apiRequest<Row[]>("/admin/booking-payouts")
      .then(setRows)
      .catch((e: Error) => setError(e.message));
  }, [version]);

  const act = (row: Row, action: string, title: string, description: string) =>
    open({
      title,
      description,
      confirmLabel: title,
      onConfirm: async () => {
        try {
          await apiRequest(`/admin/booking-payouts/${encodeURIComponent(row.reference)}/${action}`, { method: "POST" });
        } finally {
          setVersion((v) => v + 1);
        }
      },
    });

  const refund = (row: Row) =>
    open({
      title: "Cancel and refund",
      description: `${row.customerName} gets ${formatPence(row.totalInPence)} back and ${row.chefName} is not paid. This cannot be undone.`,
      confirmLabel: "Cancel and refund",
      dismissLabel: "Keep booking",
      destructive: true,
      fields: [{ name: "reason", label: "Reason (the customer sees this)", kind: "text" }],
      onConfirm: async ({ reason }) => {
        try {
          await apiRequest(`/admin/booking-payouts/${encodeURIComponent(row.reference)}/refund`, {
            method: "POST",
            body: { reason: reason.trim() },
          });
        } finally {
          setVersion((v) => v + 1);
        }
      },
    });

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Chef payouts</h2>
      {dialog}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No paid bookings yet.</p> : null}
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.reference} className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">{row.chefName}</p>
                <p className="text-sm text-muted-foreground">
                  {row.reference} · {row.customerName}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-sm text-muted-foreground">Chef gets</p>
                <p className="text-2xl font-semibold">{formatPence(row.chefEarningsInPence)}</p>
                <p className="text-sm text-muted-foreground">of {formatPence(row.totalInPence)}</p>
              </div>
            </div>
            <p className="mt-3 text-sm">
              {row.status === "CANCELLED" ? "Cancelled and refunded" : row.status === "COMPLETED" ? "Visit done" : "Paid, visit not done yet"}
              {row.payoutStatus === "TRANSFERRED" ? " · Chef paid" : ""}
              {row.payoutStatus === "FAILED" ? " · Last transfer failed" : ""}
            </p>
            {row.problemNote ? <p className="mt-2 text-sm text-destructive">Problem: {row.problemNote}</p> : null}
            <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-4">
              {row.canApprove ? (
                <Button onClick={() => act(row, "approve", "Approve payout", `Send ${formatPence(row.chefEarningsInPence)} to ${row.chefName}.`)}>
                  Approve payout
                </Button>
              ) : null}
              {row.canCancel ? (
                <Button variant="outline" onClick={() => refund(row)}>Cancel and refund</Button>
              ) : null}
              {row.problemNote && row.status !== "CANCELLED" ? (
                <Button variant="outline" onClick={() => act(row, "clear-problem", "Problem settled", "The payout can then go ahead.")}>
                  Problem settled
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
