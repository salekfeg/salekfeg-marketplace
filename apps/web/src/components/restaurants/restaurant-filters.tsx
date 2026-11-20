import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cuisineOptions } from "@/config/listings";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-background px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30";

// A plain form. Submitting it reloads the page with the filters in the address,
// so it needs no JavaScript and the filtered page can be shared as a link.
export function RestaurantFilters({
  city,
  cuisine,
}: {
  city?: string;
  cuisine?: string;
}) {
  const known: readonly string[] = cuisineOptions;
  // If the address names a cuisine that is not in the list, still show it as selected.
  const options = cuisine && !known.includes(cuisine) ? [...known, cuisine] : known;
  const filtersActive = Boolean(city || cuisine);

  return (
    <form
      action="/restaurants"
      method="get"
      className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:flex-row sm:items-end"
    >
      <div className="flex-1">
        <label htmlFor="city" className="text-sm font-medium">
          City
        </label>
        <input
          id="city"
          name="city"
          type="text"
          maxLength={100}
          defaultValue={city ?? ""}
          className={inputClass}
        />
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
            href="/restaurants"
            className="text-sm font-medium text-primary-dark underline underline-offset-4"
          >
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}