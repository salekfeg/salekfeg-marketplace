"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import { weekdayLabel } from "@/lib/chef-form";
import { formatPence } from "@/lib/format";
import type { ChefPackage } from "@/lib/listings-api";

const field = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2";

type Props = { packages: ChefPackage[]; weekdays: number[]; noticeDays: number };

export function BookingForm({ packages, weekdays, noticeDays }: Props) {
  const { status } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    packageId: packages[0]?.id ?? "",
    date: "",
    time: "18:00",
    guests: "2",
    addressLine: "",
    postcode: "",
    phone: "",
    note: "",
  });
  // Not pre-chosen, so the customer has to answer.
  const [ingredients, setIngredients] = useState<"yes" | "no" | "">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (packages.length === 0) return null;

  const set = (name: keyof typeof form) => (value: string) =>
    setForm((previous) => ({ ...previous, [name]: value }));

  const earliest = new Date(Date.now() + Math.max(1, noticeDays) * 86_400_000)
    .toISOString()
    .slice(0, 10);

  async function send() {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/bookings", {
        method: "POST",
        body: {
          ...form,
          guests: Number(form.guests),
          hasIngredients: ingredients === "yes",
          phone: form.phone.trim() || undefined,
          note: form.note.trim() || undefined,
        },
      });
      router.push("/bookings");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const input = (name: keyof typeof form, label: string, extra: Record<string, unknown> = {}) => (
    <label className="mt-3 block text-sm font-medium">
      {label}
      <input className={field} value={form[name]} onChange={(e) => set(name)(e.target.value)} {...extra} />
    </label>
  );

  return (
    <section aria-labelledby="book-heading" className="mt-6 rounded-2xl border border-border bg-card p-6">
      <h2 id="book-heading" className="text-2xl font-semibold">Request a booking</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The chef replies with a final price. You pay nothing until you approve it.
        {weekdays.length ? ` Available: ${weekdays.map(weekdayLabel).join(", ")}.` : ""}
      </p>
      <label className="mt-3 block text-sm font-medium">
        Package
        <select className={field} value={form.packageId} onChange={(e) => set("packageId")(e.target.value)}>
          {packages.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} (from about {formatPence(item.indicativePriceInPence)})
            </option>
          ))}
        </select>
      </label>
      {input("date", "Date", { type: "date", min: earliest })}
      {input("time", "Start time (UK time)", { type: "time" })}
      {input("guests", "Number of guests (1 to 50)", { type: "number", min: 1, max: 50 })}
      <fieldset className="space-y-2 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-medium">Do you have the ingredients (foodstuff)?</legend>
        {(
          [
            ["yes", "Yes, I have them. The chef only cooks."],
            ["no", "No. The chef buys them and adds the cost to the price."],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-3 text-sm">
            <input
              type="radio"
              name="ingredients"
              required
              checked={ingredients === value}
              onChange={() => setIngredients(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {input("addressLine", "Address", { maxLength: 200 })}
      {input("postcode", "Postcode", { maxLength: 10 })}
      {input("phone", "Phone (only needed if your account has none)", { type: "tel", maxLength: 20 })}
      {input("note", "Food needs, allergies or anything else (optional)", { maxLength: 500 })}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4">
        {status === "anonymous" ? (
          <Link href="/login" className="font-medium text-primary-dark underline underline-offset-4">
            Log in to request a booking
          </Link>
        ) : (
          <Button disabled={busy || !form.date} onClick={send}>
            {busy ? "Sending…" : "Send request"}
          </Button>
        )}
      </div>
    </section>
  );
}
