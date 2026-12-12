"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ALLERGENS, summarise, toggleAllergen } from "@/lib/allergens";
import type { MenuItem } from "@/lib/menu-api";

// The allergen line and button for one dish in the owner's menu editor. Saving confirms the dish.
// "onSave" gives back true when the save worked, so the panel can close.
export function DishAllergens({
  item,
  busy,
  onSave,
}: {
  item: MenuItem;
  busy: boolean;
  onSave: (codes: string[]) => Promise<boolean>;
}) {
  const noneId = useId();
  const [open, setOpen] = useState(false);
  const [none, setNone] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  const summary = summarise(item.allergens, item.allergensConfirmedAt);

  function openPanel() {
    setNone(summary.state === "NONE");
    setSelected(summary.state === "CONTAINS" ? item.allergens : []);
    setOpen(true);
  }

  // Ticking "none" clears the list, and ticking any allergen clears "none".
  function chooseNone(checked: boolean) {
    setNone(checked);
    if (checked) setSelected([]);
  }

  function toggle(code: string) {
    setNone(false);
    setSelected((current) => toggleAllergen(current, code));
  }

  const canConfirm = none || selected.length > 0;

  async function confirm() {
    if (!canConfirm) return;
    const ok = await onSave(none ? [] : selected);
    if (ok) setOpen(false);
  }

  return (
    <div className="mt-1 space-y-2">
      {summary.state === "UNCONFIRMED" ? (
        <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
          Allergens not confirmed. Customers cannot order this dish yet.
        </p>
      ) : summary.state === "NONE" ? (
        <p className="text-sm text-muted-foreground">None of the 14 allergens</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Contains: {summary.labels.join(", ")}
        </p>
      )}

      {open ? (
        <fieldset
          disabled={busy}
          className="space-y-3 rounded-xl border border-border bg-background p-4"
        >
          <legend className="px-1 text-sm font-semibold">
            Allergens in {item.name}
          </legend>
          <p className="text-sm text-muted-foreground">
            Food businesses must give customers accurate allergen information.
            Only tick what you are sure about, and ask your suppliers if you are
            not.
          </p>

          <label
            htmlFor={noneId}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium"
          >
            <input
              id={noneId}
              type="checkbox"
              checked={none}
              onChange={(event) => chooseNone(event.target.checked)}
              className="size-4 accent-primary"
            />
            None of the 14 allergens
          </label>

          <ul className="grid gap-2 sm:grid-cols-2">
            {ALLERGENS.map((allergen) => (
              <li key={allergen.code}>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.includes(allergen.code)}
                    onChange={() => toggle(allergen.code)}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                  />
                  {allergen.label}
                </label>
              </li>
            ))}
          </ul>

          {canConfirm ? null : (
            <p className="text-sm text-muted-foreground">
              Choose the allergens in this dish, or &quot;None of the 14
              allergens&quot;, to confirm.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy || !canConfirm}
              onClick={confirm}
              className="h-9 rounded-full px-4 text-sm"
            >
              {busy ? "Saving..." : "Confirm allergens"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="h-9 rounded-full px-4 text-sm"
            >
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={openPanel}
          className="h-8 rounded-full px-3 text-xs"
        >
          {summary.state === "UNCONFIRMED" ? "Set allergens" : "Edit allergens"}
        </Button>
      )}
    </div>
  );
}