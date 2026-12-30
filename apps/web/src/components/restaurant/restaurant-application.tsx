"use client";

import { Clock, Eye, ReceiptText, Settings, UtensilsCrossed, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { RestaurantImage } from "@/components/restaurant/restaurant-image";
import { Button } from "@/components/ui/button";
import { cuisineOptions } from "@/config/listings";
import { ApiError } from "@/lib/api";
import {
  createMyRestaurant,
  fetchMyRestaurant,
  submitMyRestaurant,
  updateMyRestaurant,
  type ListingStatus,
  type OwnRestaurant,
  type RestaurantInput,
} from "@/lib/restaurant-api";
import { withNext } from "@/lib/safe-redirect";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const PAGE_PATH = "/dashboard/restaurant";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";

type FieldName =
  | "name"
  | "description"
  | "cuisines"
  | "phone"
  | "email"
  | "addressLine"
  | "city"
  | "postcode";
type FieldErrors = Partial<Record<FieldName, string>>;

const emptyValues: RestaurantInput = {
  name: "",
  description: "",
  cuisines: [],
  phone: "",
  email: "",
  addressLine: "",
  city: "",
  postcode: "",
};

function valuesFrom(restaurant: OwnRestaurant): RestaurantInput {
  return {
    name: restaurant.name,
    description: restaurant.description ?? "",
    cuisines: restaurant.cuisines,
    phone: restaurant.phone ?? "",
    email: restaurant.email ?? "",
    addressLine: restaurant.addressLine ?? "",
    city: restaurant.city ?? "",
    postcode: restaurant.postcode ?? "",
  };
}

// Quick checks for fast feedback. The API repeats them, and the API is the one that counts.
function validate(values: RestaurantInput): FieldErrors {
  const errors: FieldErrors = {};
  const name = values.name.trim();

  if (name.length < 2 || name.length > 100) {
    errors.name = "Enter a name of 2 to 100 characters.";
  }
  if (values.description.trim().length > 1000) {
    errors.description = "Use no more than 1000 characters.";
  }
  if (values.phone.trim() && !/^\+?[0-9 ()-]{7,20}$/.test(values.phone.trim())) {
    errors.phone = "Enter a valid phone number, or leave it empty.";
  }
  if (values.email.trim() && !/^\S+@\S+\.\S+$/.test(values.email.trim())) {
    errors.email = "Enter a valid email address, or leave it empty.";
  }
  if (values.addressLine.trim().length > 200) {
    errors.addressLine = "Use no more than 200 characters.";
  }
  if (values.city.trim().length > 100) {
    errors.city = "Use no more than 100 characters.";
  }
  if (values.postcode.trim() && !/^[A-Za-z0-9 ]{3,10}$/.test(values.postcode.trim())) {
    errors.postcode = "Enter a valid postcode, or leave it empty.";
  }

  return errors;
}

function toInput(values: RestaurantInput): RestaurantInput {
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    cuisines: values.cuisines,
    phone: values.phone.trim(),
    email: values.email.trim(),
    addressLine: values.addressLine.trim(),
    city: values.city.trim(),
    postcode: values.postcode.trim(),
  };
}

type LoadResult =
  | { kind: "ok"; restaurant: OwnRestaurant | null }
  | { kind: "unauthorized" }
  | { kind: "error"; message: string };

// Fetches the owner's restaurant. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { restaurant } = await fetchMyRestaurant();
    return { kind: "ok", restaurant };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

const statusInfo: Record<ListingStatus, { label: string; text: string }> = {
  DRAFT: {
    label: "Draft",
    text: "Your restaurant is not visible to customers yet. Fill in the details, then submit it for review.",
  },
  PENDING_APPROVAL: {
    label: "Being reviewed",
    text: "We are reviewing your application. You cannot edit it while we do. We will update this page when there is a decision.",
  },
  APPROVED: {
    label: "Approved",
    text: "Your restaurant is live. Changes you save here go live straight away.",
  },
  REJECTED: {
    label: "Changes needed",
    text: "Your application was not approved yet. Make the changes below, then submit it again.",
  },
  SUSPENDED: {
    label: "Suspended",
    text: "Your restaurant is not visible to customers right now. You cannot edit it. Please contact support.",
  },
};

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  optional,
  type = "text",
  autoComplete,
  multiline,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  optional?: boolean;
  type?: string;
  autoComplete?: string;
  multiline?: boolean;
}) {
  const common = {
    id,
    name: id,
    value,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : undefined,
    className: inputClass,
  };

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional ? (
          <span className="font-normal text-muted-foreground"> (optional)</span>
        ) : null}
      </label>
      {multiline ? (
        <textarea
          {...common}
          rows={4}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...common}
          type={type}
          autoComplete={autoComplete}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type Loaded = { restaurant: OwnRestaurant | null } | { error: string };

export function RestaurantApplication() {
  const { status, refresh } = useAuth();
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [values, setValues] = useState<RestaurantInput>(emptyValues);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "submit" | null>(null);

  // Logged-out visitors are sent to Log in, and come back here afterwards.
  // This is only a convenience. The API is what refuses to share anything with them.
  useEffect(() => {
    if (status === "anonymous") router.replace(withNext("/login", PAGE_PATH));
  }, [status, router]);

  // Loads the owner's application once we know they are logged in.
  // State is set inside the callback, after the answer arrives.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
      } else if (result.kind === "error") {
        setLoaded({ error: result.message });
      } else {
        setLoaded({ restaurant: result.restaurant });
        if (result.restaurant) setValues(valuesFrom(result.restaurant));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [status, refresh]);

  function update<K extends keyof RestaurantInput>(
    field: K,
    value: RestaurantInput[K],
  ) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function toggleCuisine(cuisine: string) {
    setValues((current) => ({
      ...current,
      cuisines: current.cuisines.includes(cuisine)
        ? current.cuisines.filter((item) => item !== cuisine)
        : [...current.cuisines, cuisine],
    }));
  }

  function showFailure(caught: unknown) {
    if (caught instanceof ApiError && caught.status === 401) {
      void refresh();
      return;
    }
    setFormErrors(
      caught instanceof ApiError ? caught.messages : [GENERIC_MESSAGE],
    );
  }

  // Saves the form (creating the draft the first time). Returns the saved restaurant, or null.
  async function save(
    existing: OwnRestaurant | null,
  ): Promise<OwnRestaurant | null> {
    const errors = validate(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return null;

    const input = toInput(values);
    const result = existing
      ? await updateMyRestaurant(input)
      : await createMyRestaurant(input);

    setLoaded({ restaurant: result.restaurant });
    setValues(valuesFrom(result.restaurant));
    return result.restaurant;
  }

  async function onSave(
    event: React.FormEvent<HTMLFormElement>,
    existing: OwnRestaurant | null,
  ) {
    event.preventDefault();
    setFormErrors([]);
    setNotice(null);
    setBusy("save");
    try {
      const saved = await save(existing);
      if (saved) setNotice("Saved.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  async function onSubmitForReview(existing: OwnRestaurant | null) {
    setFormErrors([]);
    setNotice(null);
    setBusy("submit");
    try {
      // Saves your latest edits first, so the review sees what is on screen.
      const saved = await save(existing);
      if (!saved) return;

      const result = await submitMyRestaurant();
      setLoaded({ restaurant: result.restaurant });
      setValues(valuesFrom(result.restaurant));
      setNotice("Submitted for review.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  if (status !== "authenticated" || loaded === null) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading your application...
      </p>
    );
  }

  if ("error" in loaded) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        {loaded.error}
      </div>
    );
  }

  const restaurant = loaded.restaurant;
  const current = restaurant?.status ?? null;
  const locked = current === "PENDING_APPROVAL" || current === "SUSPENDED";
  const canSubmit = current === null || current === "DRAFT" || current === "REJECTED";
  const saveLabel = current === "APPROVED" ? "Save changes" : "Save draft";

  return (
    <div className="space-y-6">
      {restaurant ? (
        <section
          aria-labelledby="status-heading"
          className="rounded-2xl border border-border bg-card p-6"
        >
          <p className="text-sm text-muted-foreground">Status</p>
          <h2 id="status-heading" className="text-xl font-semibold">
            {statusInfo[restaurant.status].label}
          </h2>
          <p className="mt-2 text-muted-foreground">
            {statusInfo[restaurant.status].text}
          </p>
          {restaurant.rejectionReason &&
          (restaurant.status === "REJECTED" ||
            restaurant.status === "SUSPENDED") ? (
            <p className="mt-3 rounded-xl border border-secondary bg-secondary/15 p-3 text-sm">
              <span className="font-semibold">Reason: </span>
              {restaurant.rejectionReason}
            </p>
          ) : null}
          {restaurant.status === "APPROVED" ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Link
                href={`/restaurants/${encodeURIComponent(restaurant.slug)}`}
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Eye aria-hidden="true" className="size-5 shrink-0" />
                View your public page
              </Link>
              <span className="text-muted-foreground"> · </span>
              <Link
                href="/dashboard/restaurant/menu"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<UtensilsCrossed aria-hidden="true" className="size-5 shrink-0" />
                Manage your menu
              </Link>
              <span className="text-muted-foreground"> · </span>
              <Link
                href="/dashboard/restaurant/hours"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Clock aria-hidden="true" className="size-5 shrink-0" />
                Set opening hours
              </Link>
              <span className="text-muted-foreground"> · </span>
              <Link
                href="/dashboard/restaurant/settings"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Settings aria-hidden="true" className="size-5 shrink-0" />
                Delivery settings
              </Link>
              <span className="text-muted-foreground"> · </span>
              <Link
                href="/dashboard/restaurant/payments"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Wallet aria-hidden="true" className="size-5 shrink-0" />
                Payments
              </Link>
              <span className="text-muted-foreground"> · </span>
              <Link
                href="/dashboard/restaurant/orders"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<ReceiptText aria-hidden="true" className="size-5 shrink-0" />
                Orders
              </Link>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Start your application</h2>
          <p className="mt-2 text-muted-foreground">
            Add a name to save a draft. You can come back and finish it later.
            Nothing is shown to customers until we have approved it.
          </p>
        </section>
      )}

      {restaurant && restaurant.status === "APPROVED" ? (
        <RestaurantImage
          imageUrl={restaurant.imageUrl}
          name={restaurant.name}
          onChange={(imageUrl) =>
            setLoaded({ restaurant: { ...restaurant, imageUrl } })
          }
        />
      ) : null}

      <form
        onSubmit={(event) => onSave(event, restaurant)}
        noValidate
        className="space-y-5 rounded-2xl border border-border bg-card p-6"
      >
        {formErrors.length > 0 ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            {formErrors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
          >
            {notice}
          </p>
        ) : null}

        <fieldset disabled={locked || busy !== null} className="space-y-5">
          <legend className="sr-only">Restaurant details</legend>

          <TextField
            id="name"
            label="Restaurant name"
            value={values.name}
            onChange={(value) => update("name", value)}
            error={fieldErrors.name}
          />
          <TextField
            id="description"
            label="Description"
            multiline
            value={values.description}
            onChange={(value) => update("description", value)}
            error={fieldErrors.description}
          />

          <div>
            <p className="text-sm font-medium">Cuisines</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {cuisineOptions.map((cuisine) => (
                <label
                  key={cuisine}
                  className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={values.cuisines.includes(cuisine)}
                    onChange={() => toggleCuisine(cuisine)}
                    className="size-4 accent-primary"
                  />
                  {cuisine}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              id="phone"
              label="Phone"
              type="tel"
              autoComplete="tel"
              value={values.phone}
              onChange={(value) => update("phone", value)}
              error={fieldErrors.phone}
            />
            <TextField
              id="email"
              label="Contact email"
              type="email"
              autoComplete="email"
              optional
              value={values.email}
              onChange={(value) => update("email", value)}
              error={fieldErrors.email}
            />
          </div>

          <TextField
            id="addressLine"
            label="Street address"
            autoComplete="street-address"
            value={values.addressLine}
            onChange={(value) => update("addressLine", value)}
            error={fieldErrors.addressLine}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              id="city"
              label="City"
              value={values.city}
              onChange={(value) => update("city", value)}
              error={fieldErrors.city}
            />
            <TextField
              id="postcode"
              label="Postcode"
              autoComplete="postal-code"
              value={values.postcode}
              onChange={(value) => update("postcode", value)}
              error={fieldErrors.postcode}
            />
          </div>
        </fieldset>

        {locked ? null : (
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant={canSubmit ? "outline" : "default"}
              disabled={busy !== null}
              className="h-12 rounded-full px-7 text-base"
            >
              {busy === "save" ? "Saving..." : saveLabel}
            </Button>
            {canSubmit ? (
              <Button
                type="button"
                disabled={busy !== null}
                onClick={() => onSubmitForReview(restaurant)}
                className="h-12 rounded-full px-7 text-base"
              >
                {busy === "submit" ? "Submitting..." : "Submit for review"}
              </Button>
            ) : null}
          </div>
        )}
      </form>
    </div>
  );
}