"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

type Ordering = {
  acceptsCollection: boolean;
  acceptsDelivery: boolean;
  deliveryFeeInPence: number;
  minimumOrderInPence: number;
  deliveryPostcodeAreas: string[];
  prepTimeMinutes: number;
  ordersPaused: boolean;
};

type Form = {
  acceptsCollection: boolean;
  acceptsDelivery: boolean;
  ordersPaused: boolean;
  fee: string;
  minimum: string;
  areas: string;
  prep: string;
};

const toForm = (o: Ordering): Form => ({
  acceptsCollection: o.acceptsCollection,
  acceptsDelivery: o.acceptsDelivery,
  ordersPaused: o.ordersPaused,
  fee: (o.deliveryFeeInPence / 100).toFixed(2),
  minimum: (o.minimumOrderInPence / 100).toFixed(2),
  areas: o.deliveryPostcodeAreas.join(", "),
  prep: String(o.prepTimeMinutes),
});

const TICKS = [
  ["acceptsCollection", "Offer collection"],
  ["acceptsDelivery", "Offer delivery (you deliver it yourself)"],
  ["ordersPaused", "Pause new orders"],
] as const;

const FIELDS = [
  ["fee", "Delivery fee (£)"],
  ["minimum", "Minimum order (£)"],
  ["areas", "Delivery areas: first part of each postcode, such as M1, M14"],
  ["prep", "Preparation time (minutes)"],
] as const;

export function OrderingSettings() {
  const [form, setForm] = useState<Form | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ ordering: Ordering }>("/me/restaurant/ordering").then(
      ({ ordering }) => setForm(toForm(ordering)),
      (error: Error) => setMessage(error.message),
    );
  }, []);

  if (!form) return <p role="status">{message || "Loading…"}</p>;

  async function save() {
    if (!form) return;
    setBusy(true);
    setMessage("");
    try {
      const { ordering } = await apiRequest<{ ordering: Ordering }>("/me/restaurant/ordering", {
        method: "PATCH",
        body: {
          acceptsCollection: form.acceptsCollection,
          acceptsDelivery: form.acceptsDelivery,
          ordersPaused: form.ordersPaused,
          deliveryFeeInPence: Math.round(Number(form.fee) * 100),
          minimumOrderInPence: Math.round(Number(form.minimum) * 100),
          deliveryPostcodeAreas: form.areas.split(",").map((a) => a.trim()).filter(Boolean),
          prepTimeMinutes: Number(form.prep),
        },
      });
      setForm(toForm(ordering));
      setMessage("Settings saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-6">
      {TICKS.map(([name, label]) => (
        <label key={name} className="block">
          <input type="checkbox" className="mr-2" checked={form[name]}
            onChange={(e) => setForm({ ...form, [name]: e.target.checked })} />
          {label}
        </label>
      ))}
      {FIELDS.map(([name, label]) => (
        <label key={name} className="block text-sm font-medium">
          {label}
          <input
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
            inputMode={name === "areas" ? "text" : "decimal"}
            value={form[name]}
            onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          />
        </label>
      ))}
      <Button disabled={busy} onClick={save}>{busy ? "Saving…" : "Save settings"}</Button>
      {message ? <p role="status" className="text-sm">{message}</p> : null}
    </div>
  );
}
