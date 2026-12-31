"use client";

import { DishPhotoEditor } from "@/components/menu/dish-photo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { AllergenBanner } from "@/components/menu/allergen-banner";
import { DishAllergens } from "@/components/menu/dish-allergens";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { formatPence } from "@/lib/format";
import {
  createCategory,
  createItem,
  deleteCategory,
  deleteItem,
  fetchMyMenu,
  renameCategory,
  setItemAllergens,
  updateItem,
  type Availability,
  type MenuCategory,
  type MenuItem,
} from "@/lib/menu-api";
import { parsePoundsToPence, penceToPoundsText } from "@/lib/price";
import { withNext } from "@/lib/safe-redirect";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const PAGE_PATH = "/dashboard/restaurant/menu";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";

const availabilityLabels: Record<Availability, string> = {
  AVAILABLE: "Available",
  SOLD_OUT: "Sold out",
  UNAVAILABLE: "Hidden from customers",
};

type LoadResult =
  | { kind: "ok"; categories: MenuCategory[] }
  | { kind: "unauthorized" }
  | { kind: "not-ready"; message: string }
  | { kind: "error"; message: string };

// Fetches the owner's menu. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { categories } = await fetchMyMenu();
    return { kind: "ok", categories };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    // 404 means no restaurant yet. 409 means it is not approved yet.
    if (
      caught instanceof ApiError &&
      (caught.status === 404 || caught.status === 409)
    ) {
      return { kind: "not-ready", message: caught.message };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

function messageOf(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : GENERIC_MESSAGE;
}

type Loaded =
  | { kind: "ok"; categories: MenuCategory[] }
  | { kind: "not-ready"; message: string }
  | { kind: "error"; message: string };

// The form for adding or editing one dish.
function ItemForm({
  categories,
  initial,
  defaultCategoryId,
  busy,
  onSave,
  onCancel,
}: {
  categories: MenuCategory[];
  initial?: MenuItem;
  defaultCategoryId: string;
  busy: boolean;
  onSave: (values: {
    categoryId: string;
    name: string;
    description: string;
    priceInPence: number;
    availability: Availability;
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [price, setPrice] = useState(
    initial ? penceToPoundsText(initial.priceInPence) : "",
  );
  const [categoryId, setCategoryId] = useState(
    initial?.categoryId ?? defaultCategoryId,
  );
  const [availability, setAvailability] = useState<Availability>(
    initial?.availability ?? "AVAILABLE",
  );
  const [errors, setErrors] = useState<{ name?: string; price?: string }>({});

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: { name?: string; price?: string } = {};
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      next.name = "Enter a name of 2 to 100 characters.";
    }
    const parsed = parsePoundsToPence(price);
    if (!parsed.ok) next.price = parsed.error;
    if (description.trim().length > 500) {
      // Shown under the name for simplicity.
      next.name = "The description must be 500 characters or fewer.";
    }
    setErrors(next);
    if (next.name || next.price || !parsed.ok) return;

    await onSave({
      categoryId,
      name: trimmed,
      description: description.trim(),
      priceInPence: parsed.pence,
      availability,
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
          {initial ? "Edit dish" : "Add a dish"}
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
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={inputClass}
            />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="text-sm font-medium">
              Price in pounds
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
          <label className="text-sm font-medium">
            Category
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className={inputClass}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Availability
            <select
              value={availability}
              onChange={(event) =>
                setAvailability(event.target.value as Availability)
              }
              className={inputClass}
            >
              {(Object.keys(availabilityLabels) as Availability[]).map(
                (value) => (
                  <option key={value} value={value}>
                    {availabilityLabels[value]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={busy}
          className="h-10 rounded-full px-5 text-sm"
        >
          {busy ? "Saving..." : initial ? "Save dish" : "Add dish"}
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

export function MenuEditor() {
  const { status, user, refresh } = useAuth();
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newCategory, setNewCategory] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [addingIn, setAddingIn] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  const isOwner =
    status === "authenticated" &&
    Boolean(user?.roles.includes("RESTAURANT_OWNER"));

  // Logged-out visitors are sent to Log in, and come back here afterwards.
  useEffect(() => {
    if (status === "anonymous") router.replace(withNext("/login", PAGE_PATH));
  }, [status, router]);

  // Loads the menu. State is set inside the callback, after the answer arrives.
  useEffect(() => {
    if (!isOwner) return;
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
  }, [isOwner, reloadKey, refresh]);

  // Runs one change, shows the result, and reloads the menu so the screen matches the server.
  async function run(work: () => Promise<void>, success?: string): Promise<boolean> {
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
        setError(messageOf(caught));
      }
      return false;
    } finally {
      setBusy(false);
      setReloadKey((value) => value + 1);
    }
  }

  if (status === "loading") {
    return (
      <p role="status" className="text-muted-foreground">
        Loading...
      </p>
    );
  }
  if (status === "anonymous") {
    return (
      <p role="status" className="text-muted-foreground">
        Taking you to the log in page...
      </p>
    );
  }

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Menu management is not available yet</h2>
        <p className="mt-2 text-muted-foreground">
          You can manage a menu once your restaurant application has been
          approved.
        </p>
        <Link
          href="/dashboard/restaurant"
          className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          Go to your restaurant application
        </Link>
      </div>
    );
  }

  if (loaded === null) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading your menu...
      </p>
    );
  }

  if (loaded.kind === "not-ready") {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">You cannot edit the menu right now</h2>
        <p className="mt-2 text-muted-foreground">{loaded.message}</p>
        <Link
          href="/dashboard/restaurant"
          className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          Go to your restaurant
        </Link>
      </div>
    );
  }

  if (loaded.kind === "error") {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        {loaded.message}
      </div>
    );
  }

  const categories = loaded.categories;

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newCategory.trim();
    if (name.length < 2 || name.length > 100) {
      setError("Enter a category name of 2 to 100 characters.");
      return;
    }
    const ok = await run(async () => {
      await createCategory(name);
    }, `Added the category ${name}.`);
    if (ok) setNewCategory("");
  }

  async function saveRename(id: string) {
    const name = renameValue.trim();
    if (name.length < 2 || name.length > 100) {
      setError("Enter a category name of 2 to 100 characters.");
      return;
    }
    const ok = await run(async () => {
      await renameCategory(id, name);
    }, "Category renamed.");
    if (ok) setRenamingId(null);
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Changes appear on your public page straight away. Dishes marked Hidden
        are never shown to customers.
      </p>

      <AllergenBanner categories={categories} />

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

      <form
        onSubmit={addCategory}
        noValidate
        className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-end"
      >
        <label className="flex-1 text-sm font-medium">
          New category
          <input
            value={newCategory}
            onChange={(event) => setNewCategory(event.target.value)}
            disabled={busy}
            maxLength={100}
            placeholder="For example, Rice dishes"
            className={inputClass}
          />
        </label>
        <Button
          type="submit"
          disabled={busy}
          className="h-12 rounded-full px-6 text-base"
        >
          Add category
        </Button>
      </form>

      {categories.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">
          Your menu is empty. Add a category first, then add dishes to it.
        </p>
      ) : (
        <ul className="space-y-6">
          {categories.map((category) => (
            <li
              key={category.id}
              className="rounded-2xl border border-border bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                {renamingId === category.id ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      aria-label="Category name"
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      disabled={busy}
                      maxLength={100}
                      className={`${inputClass} !mt-0 max-w-xs`}
                    />
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => saveRename(category.id)}
                      className="h-10 rounded-full px-5 text-sm"
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setRenamingId(null)}
                      className="h-10 rounded-full px-5 text-sm"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <h2 className="text-xl font-semibold">{category.name}</h2>
                )}

                {renamingId === category.id ? null : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setRenamingId(category.id);
                        setRenameValue(category.name);
                      }}
                      className="h-9 rounded-full px-4 text-sm"
                    >
                      Rename
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        setDeletingCategoryId(
                          deletingCategoryId === category.id ? null : category.id,
                        )
                      }
                      className="h-9 rounded-full px-4 text-sm"
                    >
                      Delete
                    </Button>
                  </div>
                )}
              </div>

              {deletingCategoryId === category.id ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3 text-sm">
                  <span>
                    Delete the category {category.name}? A category with dishes
                    in it cannot be deleted.
                  </span>
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await run(async () => {
                        await deleteCategory(category.id);
                      }, `Deleted the category ${category.name}.`);
                      setDeletingCategoryId(null);
                    }}
                    className="h-9 rounded-full px-4 text-sm"
                  >
                    Yes, delete it
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setDeletingCategoryId(null)}
                    className="h-9 rounded-full px-4 text-sm"
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}

              {category.items.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No dishes in this category yet.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-border">
                  {category.items.map((item) => (
                    <li key={item.id} className="py-4">
                      {editingItemId === item.id ? (
                        <ItemForm
                          categories={categories}
                          initial={item}
                          defaultCategoryId={category.id}
                          busy={busy}
                          onCancel={() => setEditingItemId(null)}
                          onSave={async (values) => {
                            const ok = await run(async () => {
                              await updateItem(item.id, values);
                            }, `Saved ${values.name}.`);
                            if (ok) setEditingItemId(null);
                          }}
                        />
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <DishPhotoEditor base={`/me/restaurant/menu/items/${item.id}/image`} name={item.name} initial={item.imageUrl} />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{item.name}</p>
                            <DishAllergens
                              item={item}
                              busy={busy}
                              onSave={(codes) =>
                                run(async () => {
                                  await setItemAllergens(item.id, codes);
                                }, `Saved allergens for ${item.name}.`)
                              }
                            />
                            {item.description ? (
                              <p className="mt-1 text-sm text-muted-foreground">
                                {item.description}
                              </p>
                            ) : null}
                            <p className="mt-1 text-sm font-medium">
                              {formatPence(item.priceInPence)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-sm">
                              <span className="sr-only">
                                Availability of {item.name}
                              </span>
                              <select
                                value={item.availability}
                                disabled={busy}
                                onChange={(event) =>
                                  run(async () => {
                                    await updateItem(item.id, {
                                      availability: event.target
                                        .value as Availability,
                                    });
                                  }, `Updated ${item.name}.`)
                                }
                                className="rounded-full border border-input bg-background px-3 py-2 text-sm"
                              >
                                {(
                                  Object.keys(availabilityLabels) as Availability[]
                                ).map((value) => (
                                  <option key={value} value={value}>
                                    {availabilityLabels[value]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={busy}
                              onClick={() => setEditingItemId(item.id)}
                              className="h-9 rounded-full px-4 text-sm"
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                setDeletingItemId(
                                  deletingItemId === item.id ? null : item.id,
                                )
                              }
                              className="h-9 rounded-full px-4 text-sm"
                            >
                              Delete
                            </Button>
                          </div>
                        </div>
                      )}

                      {deletingItemId === item.id ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3 text-sm">
                          <span>Delete {item.name}? This cannot be undone.</span>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              await run(async () => {
                                await deleteItem(item.id);
                              }, `Deleted ${item.name}.`);
                              setDeletingItemId(null);
                            }}
                            className="h-9 rounded-full px-4 text-sm"
                          >
                            Yes, delete it
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setDeletingItemId(null)}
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

              <div className="mt-4">
                {addingIn === category.id ? (
                  <ItemForm
                    categories={categories}
                    defaultCategoryId={category.id}
                    busy={busy}
                    onCancel={() => setAddingIn(null)}
                    onSave={async (values) => {
                      const ok = await run(async () => {
                        await createItem(values);
                      }, `Added ${values.name}.`);
                      if (ok) setAddingIn(null);
                    }}
                  />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setAddingIn(category.id)}
                    className="h-10 rounded-full px-5 text-sm"
                  >
                    Add a dish
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}