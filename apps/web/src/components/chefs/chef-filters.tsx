/*import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cuisineOptions } from "@/config/listings";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-background px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30";

// A plain form. Submitting it reloads the page with the filters in the address,
// so it needs no JavaScript and the filtered page can be shared as a link.
export function ChefFilters({
  area,
  cuisine,
}: {
  area?: string;
  cuisine?: string;
}) {
  const known: readonly string[] = cuisineOptions;
  // If the address names a cuisine that is not in the list, still show it as selected.
  const options = cuisine && !known.includes(cuisine) ? [...known, cuisine] : known;
  const filtersActive = Boolean(area || cuisine);

  return (
    <form
      action="/chefs"
      method="get"
      className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:flex-row sm:items-end"
    >
      <div className="flex-1">
        <label htmlFor="area" className="text-sm font-medium">
          Area you need a chef in
        </label>
        <input
          id="area"
          name="area"
          type="text"
          maxLength={100}
          defaultValue={area ?? ""}
          aria-describedby="area-hint"
          className={inputClass}
        />
        <p id="area-hint" className="mt-1 text-xs text-muted-foreground">
          Type the area as chefs write it, for example Manchester.
        </p>
      </div>

      <div className="flex-1">
        <label htmlFor="cuisine" className="text-sm font-medium">
          Cuisine
        </label>
        <select
          id="cuisine"
          name="cuisine"
          defaultValue={cuisine ?? ""}
          className={inputClass}
        >
          <option value="">All cuisines</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" className="h-12 rounded-full px-7 text-base">
          Search
        </Button>
        {filtersActive ? (
          <Link
            href="/chefs"
            className="text-sm font-medium text-primary-dark underline underline-offset-4"
          >
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}*/


import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cuisineOptions } from "@/config/listings";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-background px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30";

export function ChefFilters({
  area,
  cuisine,
}: {
  area?: string;
  cuisine?: string;
}) {
  const known: readonly string[] = cuisineOptions;

  const options =
    cuisine && !known.includes(cuisine) ? [...known, cuisine] : known;

  const filtersActive = Boolean(area || cuisine);

  return (
    <form
      action="/chefs"
      method="get"
      className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:flex-row sm:items-start"
    >
      {/* Area */}
      <div className="flex-1 min-w-0">
        <label htmlFor="area" className="text-sm font-medium">
          Area you need a chef in
        </label>

        <input
          id="area"
          name="area"
          type="text"
          maxLength={100}
          defaultValue={area ?? ""}
          aria-describedby="area-hint"
          className={inputClass}
        />

        <p id="area-hint" className="mt-1 text-xs text-muted-foreground">
          Type the area as chefs write it, for example Manchester.
        </p>
      </div>

      {/* Cuisine */}
      <div className="flex-1 min-w-0">
        <label htmlFor="cuisine" className="text-sm font-medium">
          Cuisine
        </label>

        <select
          id="cuisine"
          name="cuisine"
          defaultValue={cuisine ?? ""}
          className={inputClass}
        >
          <option value="">All cuisines</option>

          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      {/* Search button */}
      <div className="flex items-center gap-3 sm:pt-6">
        <Button type="submit" className="h-12 rounded-full px-7 text-base">
          Search
        </Button>

        {filtersActive && (
          <Link
            href="/chefs"
            className="text-sm font-medium text-primary-dark underline underline-offset-4"
          >
            Clear
          </Link>
        )}
      </div>
    </form>
  );
}

