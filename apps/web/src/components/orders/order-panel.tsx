"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { formatPence } from "@/lib/format";
import { placeOrder, quoteOrder, type Basket, type PaymentMode, type Totals } from "@/lib/orders-api";

type Dish = { id: string; name: string; priceInPence: number };

const field = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2";

type Props = {
  restaurantId: string;
  dishes: Dish[];
  collection: boolean;
  delivery: boolean;
  paused: boolean;
};

export function OrderPanel({ restaurantId, dishes, collection, delivery, paused }: Props) {
  const { status } = useAuth();
  const router = useRouter();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [fulfilment, setFulfilment] = useState<Basket["fulfilment"]>(
    collection ? "COLLECTION" : "DELIVERY",
  );
  const [address, setAddress] = useState("");
  const [postcode, setPostcode] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [totals, setTotals] = useState<Totals | null>(null);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Kept while the same order is being resent, so it can never be charged twice.
  const attempt = useRef({ body: "", key: "" });

  if (dishes.length === 0) return null;
  if (paused) return <p className="mt-10">This restaurant has paused orders for now.</p>;

  const basket: Basket = {
    restaurantId,
    fulfilment,
    lines: Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([dishId, quantity]) => ({ dishId, quantity })),
    ...(fulfilment === "DELIVERY" ? { deliveryPostcode: postcode } : {}),
  };

  // Any change that affects the price hides the old total.
  const changed = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setTotals(null);
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      const failure = caught instanceof ApiError ? caught : new ApiError(0, []);
      // A refused attempt is finished, so the next one needs a new key.
      // Unknown outcomes and orders still processing keep the same key.
      const finished =
        failure.status >= 400 && failure.status < 500 && failure.code !== "ORDER_IN_PROGRESS";
      if (finished) attempt.current = { body: "", key: "" };
      setError(
        failure.status === 0 || failure.status >= 500
          ? "Something went wrong. Check My orders before trying again."
          : failure.message,
      );
    } finally {
      setBusy(false);
    }
  }

  const getTotal = () =>
    run(async () => {
      const quote = await quoteOrder(basket);
      setTotals(quote.totals);
      setPaymentMode(quote.paymentMode);
    });

  const pay = () =>
    run(async () => {
      const details = {
        ...basket,
        ...(fulfilment === "DELIVERY" ? { deliveryAddressLine: address } : {}),
        ...(phone.trim() ? { phone } : {}),
        note,
        // The pretend provider's token. No card details and no real money. With Stripe there is
        // no token: the customer pays on Stripe's own page.
        ...(paymentMode === "redirect" ? {} : { paymentToken: "sim_success" }),
      };
      const body = JSON.stringify(details);
      if (attempt.current.body !== body) {
        attempt.current = { body, key: crypto.randomUUID() };
      }
      const placed = await placeOrder({ ...details, checkoutKey: attempt.current.key });
      if (placed.checkoutUrl) {
        // Off to Stripe. The order is only placed once Stripe confirms the payment to us.
        window.location.assign(placed.checkoutUrl);
        return;
      }
      router.push("/orders");
    });

  return (
    <section aria-labelledby="order-heading" className="mt-10 rounded-2xl border border-border bg-card p-6">
      <h2 id="order-heading" className="text-2xl font-semibold">Your order</h2>

      <ul className="mt-4 divide-y divide-border">
        {dishes.map((dish) => (
          <li key={dish.id} className="flex items-center justify-between gap-4 py-2">
            <label htmlFor={`qty-${dish.id}`}>
              {dish.name} ({formatPence(dish.priceInPence)})
            </label>
            <select
              id={`qty-${dish.id}`}
              className="rounded-lg border border-border bg-background px-2 py-1"
              value={quantities[dish.id] ?? 0}
              onChange={(event) =>
                changed(setQuantities)({ ...quantities, [dish.id]: Number(event.target.value) })
              }
            >
              {Array.from({ length: 11 }, (_, n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>

      <label className="mt-4 block text-sm font-medium">
        Collection or delivery
        <select
          className={field}
          value={fulfilment}
          onChange={(event) => changed(setFulfilment)(event.target.value as Basket["fulfilment"])}
        >
          {collection ? <option value="COLLECTION">Collection</option> : null}
          {delivery ? <option value="DELIVERY">Delivery</option> : null}
        </select>
      </label>

      {fulfilment === "DELIVERY" ? (
        <>
          <label className="mt-3 block text-sm font-medium">
            Address
            <input className={field} value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <label className="mt-3 block text-sm font-medium">
            Postcode
            <input className={field} value={postcode} maxLength={20} onChange={(e) => changed(setPostcode)(e.target.value)} />
          </label>
        </>
      ) : null}

      <label className="mt-3 block text-sm font-medium">
        Phone (only needed if your account has none)
        <input className={field} type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="mt-3 block text-sm font-medium">
        Note for the restaurant (optional)
        <input className={field} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>

      {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}

      {totals ? (
        <dl className="mt-4 grid grid-cols-2 gap-1 text-sm">
          <dt>Food</dt><dd className="text-right">{formatPence(totals.subtotalInPence)}</dd>
          <dt>Delivery fee</dt><dd className="text-right">{formatPence(totals.deliveryFeeInPence)}</dd>
          <dt>Service fee</dt><dd className="text-right">{formatPence(totals.serviceFeeInPence)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">{formatPence(totals.totalInPence)}</dd>
        </dl>
      ) : null}

      <div className="mt-4">
        {status === "anonymous" ? (
          <Link href="/login" className="font-medium text-primary-dark underline underline-offset-4">
            Log in to order
          </Link>
        ) : (
          <Button disabled={busy || basket.lines.length === 0} onClick={totals ? pay : getTotal}>
            {busy ? "Please wait…" : totals
                ? paymentMode === "redirect"
                  ? "Continue to secure payment"
                  : "Place order (test payment)"
                : "See total"}
          </Button>
        )}
      </div>
    </section>
  );
}
