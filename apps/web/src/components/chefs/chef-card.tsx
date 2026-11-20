import Link from "next/link";
import { DemoBadge } from "@/components/listings/demo-badge";
import { PlaceholderImage } from "@/components/listings/placeholder-image";
import type { ChefSummary } from "@/lib/listings-api";

export function ChefCard({ chef }: { chef: ChefSummary }) {
  return (
    <article className="relative flex w-full flex-col rounded-3xl border border-border bg-card p-5 transition-shadow hover:shadow-md">
      <PlaceholderImage kind="chef" />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">
          {/* The empty ::after stretches this one link over the whole card. */}
          <Link
            href={`/chefs/${encodeURIComponent(chef.slug)}`}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {chef.displayName}
          </Link>
        </h2>
        <DemoBadge name={chef.displayName} />
      </div>

      {chef.serviceAreas.length > 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Covers {chef.serviceAreas.join(", ")}
        </p>
      ) : null}

      {chef.cuisines.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {chef.cuisines.map((cuisine) => (
            <li
              key={cuisine}
              className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium"
            >
              {cuisine}
            </li>
          ))}
        </ul>
      ) : null}

      {chef.specialities.length > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Specialities: {chef.specialities.join(", ")}
        </p>
      ) : null}

      {chef.bio ? (
        <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
          {chef.bio}
        </p>
      ) : null}
    </article>
  );
}