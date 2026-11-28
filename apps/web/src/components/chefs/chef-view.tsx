import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { DemoBadge } from "@/components/listings/demo-badge";
import { PlaceholderImage } from "@/components/listings/placeholder-image";
import { ApiError } from "@/lib/api";
import { formatPence } from "@/lib/format";
import { fetchChef, type ChefDetail } from "@/lib/listings-api";

export async function ChefView({ slug }: { slug: string }) {
  let chef: ChefDetail | null = null;

  try {
    chef = await fetchChef(slug);
  } catch (error) {
    // A missing, pending, rejected or suspended chef all give the same 404.
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }
    chef = null;
  }

  if (!chef) {
    return (
      <div className="mx-auto w-full max-w-4xl px-6 py-16">
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive"
        >
          We could not load this home chef right now. Please try again in a
          moment.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pb-16 pt-10">
      <Link
        href="/chefs"
        className="inline-flex items-center gap-2 text-sm font-medium text-primary-dark underline underline-offset-4"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All home chefs
      </Link>

      <div className="mt-6">
        <PlaceholderImage kind="chef" />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold sm:text-4xl">
          {chef.displayName}
        </h1>
        <DemoBadge name={chef.displayName} />
      </div>

      {chef.yearsOfExperience !== null ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {chef.yearsOfExperience}{" "}
          {chef.yearsOfExperience === 1 ? "year" : "years"} of experience
        </p>
      ) : null}

      {chef.cuisines.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {chef.cuisines.map((cuisine) => (
            <li
              key={cuisine}
              className="rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium"
            >
              {cuisine}
            </li>
          ))}
        </ul>
      ) : null}

      {chef.bio ? (
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
          {chef.bio}
        </p>
      ) : null}

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        {chef.specialities.length > 0 ? (
          <div>
            <dt className="text-sm text-muted-foreground">Specialities</dt>
            <dd className="font-medium">{chef.specialities.join(", ")}</dd>
          </div>
        ) : null}
        {chef.serviceAreas.length > 0 ? (
          <div>
            <dt className="text-sm text-muted-foreground">Covers</dt>
            <dd className="font-medium">{chef.serviceAreas.join(", ")}</dd>
          </div>
        ) : null}
      </dl>

      <section aria-labelledby="packages-heading" className="mt-10">
        <h2 id="packages-heading" className="text-2xl font-semibold">
          Packages
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Prices are a guide only. The final price is agreed with the chef when
          you send a booking request. Booking is not available yet.
        </p>

        {chef.packages.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-muted-foreground">
            This chef has not added any packages yet.
          </p>
        ) : (
          <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
            {chef.packages.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-4 p-4"
              >
                <div>
                  <p className="font-semibold">{item.name}</p>
                  {item.description ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {item.description}
                    </p>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs text-muted-foreground">Guide price</p>
                  <p className="font-semibold">
                    From  {formatPence(item.indicativePriceInPence)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}