"use client";

import { DishPhotoEditor } from "@/components/menu/dish-photo";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { formatPence } from "@/lib/format";
import {
  createPackage,
  deletePackage,
  fetchMyPackages,
  updatePackage,
  type ChefPackage,
  type PackageInput,
} from "@/lib/package-api";
import { parsePoundsToPence, penceToPoundsText } from "@/lib/price";
import type { ListingStatus } from "@/lib/restaurant-api";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const MAX_PACKAGES = 10;

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";

type Loaded =
  | { kind: "ok"; packages: ChefPackage[] }
  | { kind: "error"; message: string };

type LoadResult = Loaded | { kind: "unauthorized" };

// Fetches the chef's packages. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { packages } = await fetchMyPackages();
    return { kind: "ok", packages };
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

type FormErrors = { name?: string; description?: string; price?: string };

// The form for adding or editing one package.
function PackageForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial?: ChefPackage;
  busy: boolean;
  onSave: (values: PackageInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [price, setPrice] = useState(
    initial ? penceToPoundsText(initial.indicativePriceInPence) : "",
  );
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [errors, setErrors] = useState<FormErrors>({});

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: FormErrors = {};

    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      next.name = "Enter a name of 2 to 100 characters.";
    }
    if (description.trim().length > 500) {
      next.description = "Use no more than 500 characters.";
    }
    const parsed = parsePoundsToPence(price);
    if (!parsed.ok) next.price = parsed.error;

    setErrors(next);
    if (next.name || next.description || next.price || !parsed.ok) return;

    await onSave({
      name: trimmed,
      description: description.trim(),
      indicativePriceInPence: parsed.pence,
      isActive,
    });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-xl border border-border bg-background p-4"
    >
      <fieldset disabled={busy} className="space-y-4">
        <legend className="font-semibold">
          {initial ? "Edit package" : "Add a package"}
        </legend>
        <div>
          <label className="text-sm font-medium">
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={errors.name ? true : undefined}
              className={inputClass}
            />
          </label>
          {errors.name ? (
            <p className="mt-1 text-sm text-destructive">{errors.name}</p>
          ) : null}
        </div>
        <div>
          <label className="text-sm font-medium">
            Description{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              aria-invalid={errors.description ? true : undefined}
              className={inputClass}
            />
          </label>
          {errors.description ? (
            <p className="mt-1 text-sm text-destructive">{errors.description}</p>
          ) : null}
        </div>
        <div>
          <label className="text-sm font-medium">
            Guide price in pounds
            <input
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              aria-invalid={errors.price ? true : undefined}
              className={inputClass}
            />
          </label>
          {errors.price ? (
            <p className="mt-1 text-sm text-destructive">{errors.price}</p>
          ) : null}
        </div>
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            className="size-4 accent-primary"
          />
          Show this package to customers
        </label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={busy}
          className="h-10 rounded-full px-5 text-sm"
        >
          {busy ? "Saving..." : initial ? "Save package" : "Add package"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
          className="h-10 rounded-full px-5 text-sm"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ChefPackages({ status }: { status: ListingStatus }) {
  const { refresh } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Same rule as the API: packages are locked while pending review or suspended.
  const locked = status === "PENDING_APPROVAL" || status === "SUSPENDED";

  // Loads the packages. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
        return;
      }
      setLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, refresh]);

  // Runs one change, shows the result, and reloads the list so the screen matches the server.
  async function run(
    work: () => Promise<void>,
    success?: string,
  ): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await work();
      if (success) setNotice(success);
      return true;
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        void refresh();
      } else {
        setError(caught instanceof ApiError ? caught.message : GENERIC_MESSAGE);
      }
      return false;
    } finally {
      setBusy(false);
      setReloadKey((value) => value + 1);
    }
  }

  const packages = loaded?.kind === "ok" ? loaded.packages : [];
  const atLimit = packages.length >= MAX_PACKAGES;

  return (
    <section
      aria-labelledby="packages-heading"
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
    >
      <div>
        <h2 id="packages-heading" className="text-xl font-semibold">
          Your packages
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Describe what you offer, with a guide price. You agree the final price
          with the customer when they book. You need at least one visible
          package before you can submit your application.
        </p>
      </div>

      {locked ? (
        <p className="rounded-xl border border-border bg-muted p-3 text-sm">
          You cannot change your packages while your application is being
          reviewed or your profile is suspended.
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {loaded === null ? (
        <p role="status" className="text-muted-foreground">
          Loading your packages...
        </p>
      ) : loaded.kind === "error" ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {loaded.message}
        </div>
      ) : packages.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          You have not added any packages yet.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {packages.map((item) => (
            <li key={item.id} className="py-4">
              {editingId === item.id ? (
                <PackageForm
                  initial={item}
                  busy={busy}
                  onCancel={() => setEditingId(null)}
                  onSave={async (values) => {
                    const ok = await run(async () => {
                      await updatePackage(item.id, values);
                    }, `Saved ${values.name}.`);
                    if (ok) setEditingId(null);
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <DishPhotoEditor base={`/me/chef/packages/${item.id}/image`} name={item.name} initial={item.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {item.name}
                      {item.isActive ? null : (
                        <span className="ml-2 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold">
                          Hidden
                        </span>
                      )}
                    </p>
                    {item.description ? (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {item.description}
                      </p>
                    ) : null}
                    <p className="mt-1 text-sm font-medium">
                      Guide price: {formatPence(item.indicativePriceInPence)}
                    </p>
                  </div>
                  {locked ? null : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await updatePackage(item.id, {
                              isActive: !item.isActive,
                            });
                          }, item.isActive ? `Hid ${item.name}.` : `Showing ${item.name}.`)
                        }
                        className="h-9 rounded-full px-4 text-sm"
                      >
                        {item.isActive ? "Hide" : "Show"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setEditingId(item.id)}
                        className="h-9 rounded-full px-4 text-sm"
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setDeletingId(deletingId === item.id ? null : item.id)
                        }
                        className="h-9 rounded-full px-4 text-sm"
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {deletingId === item.id ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3 text-sm">
                  <span>Delete {item.name}? This cannot be undone.</span>
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await run(async () => {
                        await deletePackage(item.id);
                      }, `Deleted ${item.name}.`);
                      setDeletingId(null);
                    }}
                    className="h-9 rounded-full px-4 text-sm"
                  >
                    Yes, delete it
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setDeletingId(null)}
                    className="h-9 rounded-full px-4 text-sm"
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {locked || loaded === null || loaded.kind === "error" ? null : adding ? (
        <PackageForm
          busy={busy}
          onCancel={() => setAdding(false)}
          onSave={async (values) => {
            const ok = await run(async () => {
              await createPackage(values);
            }, `Added ${values.name}.`);
            if (ok) setAdding(false);
          }}
        />
      ) : (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || atLimit}
            onClick={() => setAdding(true)}
            className="h-10 rounded-full px-5 text-sm"
          >
            Add a package
          </Button>
          {atLimit ? (
            <p className="text-sm text-muted-foreground">
              You have reached the limit of {MAX_PACKAGES} packages.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}