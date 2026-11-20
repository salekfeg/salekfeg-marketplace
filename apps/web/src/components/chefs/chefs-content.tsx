import Link from "next/link";
import { ChefCard } from "@/components/chefs/chef-card";
import { ChefFilters } from "@/components/chefs/chef-filters";
import { Pagination } from "@/components/listings/pagination";
import { fetchChefs, type ChefSummary, type Paged } from "@/lib/listings-api";
import {
  cleanPage,
  cleanText,
  type RawSearchParams,
} from "@/lib/search-params";

// Reads the filters from the address, asks the API, and shows the result.
// searchParams is request-time data, so the page wraps this in <Suspense>.
export async function ChefsContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const raw = await searchParams;
  const area = cleanText(raw.area);
  const cuisine = cleanText(raw.cuisine);
  const page = cleanPage(raw.page);
  const filtersActive = Boolean(area || cuisine);

  let result: Paged<ChefSummary> | null = null;
  try {
    result = await fetchChefs({ area, cuisine, page });
  } catch {
    // The visitor sees a friendly message. Technical details are never shown.
    result = null;
  }

  return (
    <div className="space-y-8">
      <ChefFilters area={area} cuisine={cuisine} />

      {result === null ? (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive"
        >
          We could not load home chefs right now. Please try again in a moment.
        </div>
      ) : result.total === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold">
            {filtersActive
              ? "No home chefs match your search."
              : "No home chefs have joined yet."}
          </p>
          <p className="mt-2 text-muted-foreground">
            {filtersActive
              ? "Try a different area or cuisine."
              : "Please check back soon."}
          </p>
          {filtersActive ? (
            <Link
              href="/chefs"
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
            href="/chefs"
            className="mt-4 inline-block font-medium text-primary-dark underline underline-offset-4"
          >
            Go back to the first page
          </Link>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {result.total} {result.total === 1 ? "home chef" : "home chefs"}{" "}
            found
          </p>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {result.items.map((chef) => (
              <li key={chef.id} className="flex">
                <ChefCard chef={chef} />
              </li>
            ))}
          </ul>
          <Pagination
            basePath="/chefs"
            query={{ area, cuisine }}
            page={result.page}
            totalPages={Math.ceil(result.total / result.pageSize)}
          />
        </>
      )}
    </div>
  );
}