import Link from "next/link";
import { DemoBadge } from "@/components/listings/demo-badge";
import { ListingImage } from "@/components/listings/listing-image";
import type { RestaurantSummary } from "@/lib/listings-api";

export function RestaurantCard({
  restaurant,
}: {
  restaurant: RestaurantSummary;
}) {
  return (
    <article className="relative flex flex-col rounded-3xl border border-border bg-card p-5 transition-shadow hover:shadow-md">
      <ListingImage
        kind="restaurant"
        src={restaurant.imageUrl}
        alt=""
        width={640}
        sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
      />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">
          {/* The empty ::after stretches this one link over the whole card. */}
          <Link
            href={`/restaurants/${encodeURIComponent(restaurant.slug)}`}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {restaurant.name}
          </Link>
        </h2>
        <DemoBadge name={restaurant.name} />
      </div>

      {restaurant.city ? (
        <p className="mt-1 text-sm text-muted-foreground">{restaurant.city}</p>
      ) : null}

      {restaurant.cuisines.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {restaurant.cuisines.map((cuisine) => (
            <li
              key={cuisine}
              className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium"
            >
              {cuisine}
            </li>
          ))}
        </ul>
      ) : null}

      {restaurant.description ? (
        <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
          {restaurant.description}
        </p>
      ) : null}
    </article>
  );
}