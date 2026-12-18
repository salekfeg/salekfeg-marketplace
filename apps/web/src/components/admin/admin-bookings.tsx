"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import { BOOKING_STATUS, type Booking } from "@/lib/bookings-api";
import { formatPence } from "@/lib/format";

export function AdminBookings() {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<Booking[]>("/admin/bookings").then(setBookings, (e: Error) => setError(e.message));
  }, []);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!bookings) return <p role="status">Loading…</p>;
  if (bookings.length === 0) return <p>No bookings yet.</p>;

  return (
    <ul className="space-y-3">
      {bookings.map((b) => (
        <li key={b.reference} className="rounded-2xl border border-border bg-card p-4">
          <p className="font-semibold">
            {b.reference} · {b.chefName} · {b.packageName}
            {b.priceInPence ? ` · ${formatPence(b.priceInPence)}` : ""}
          </p>
          <p className="text-sm">
            {BOOKING_STATUS[b.status]} · {b.date} at {b.time} · {b.guests} guests
          </p>
          <p className="text-sm">
            {b.customerName}, {b.customerPhone} · {b.addressLine}, {b.postcode}
          </p>
          {b.declineReason ? <p className="text-sm">Reason: {b.declineReason}</p> : null}
        </li>
      ))}
    </ul>
  );
}
