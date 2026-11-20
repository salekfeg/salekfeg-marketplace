import Link from "next/link";
import { Pagination } from "@/components/listings/pagination";
import { RestaurantCard } from "@/components/restaurants/restaurant-card";
import { RestaurantFilters } from "@/components/restaurants/restaurant-filters";
import {
  fetchRestaurants,
  type Paged,
  type RestaurantSummary,
} from "@/lib/listings-api";
import {
  cleanPage,
  cleanText,
  type RawSearchParams,
} from "@/lib/search-params";

// Reads the filters from the address, asks the API, and shows the result.
// searchParams is request-time data, so the page wraps this in <Suspense>.
export async function RestaurantsContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const raw = await searchParams;
  const city = cleanText(raw.city);
  const cuisine = cleanText(raw.cuisine);
  const page = cleanPage(raw.page);
  const filtersActive = Boolean(city || cuisine);

  let result: Paged<RestaurantSummary> | null = null;
  try {
    result = await fetchRestaurants({ city, cuisine, page });
  } catch {
    // The visitor sees a friendly message. Technical details are never shown.
    result = null;
  }

  return (
    <div className="space-y-8">
      <RestaurantFilters city={city} cuisine={cuisine} />

      {result === null ? (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive"
        >
          We could not load restaurants right now. Please try again in a moment.
        </div>
      ) : result.total === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold">
            {filtersActive
              ? "No restaurants match your search."
              : "No restaurants have joined yet."}
          </p>
          <p className="mt-2 text-muted-foreground">
            {filtersActive
              ? "Try a different city or cuisine."
              : "Please check back soon."}
          </p>
          {filtersActive ? (
            <Link
              href="/restaurants"
              className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
            >
              Clear the filters
            </Link>
          ) : null}
        </div>
      ) : result.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold">That page does not exist.</p>
          <Link
            href="/restaurants"
            className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
          >
            Go back to the first page
          </Link>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {result.total} {result.total === 1 ? "restaurant" : "restaurants"}{" "}
            found
          </p>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {result.items.map((restaurant) => (
              <li key={restaurant.id} className="flex">
                <div className="flex w-full">
                  <RestaurantCard restaurant={restaurant} />
                </div>
              </li>
            ))}
          </ul>
          <Pagination
            basePath="/restaurants"
            query={{ city, cuisine }}
            page={result.page}
            totalPages={Math.ceil(result.total / result.pageSize)}
          />
        </>
      )}
    </div>
  );
}