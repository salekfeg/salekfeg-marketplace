import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin } from "lucide-react";
import { DemoBadge } from "@/components/listings/demo-badge";
import { DishThumb } from "@/components/menu/dish-photo";
import { ListingImage } from "@/components/listings/listing-image";
import { DishAllergenInfo } from "@/components/restaurant/dish-allergen-info";
import { OrderPanel } from "@/components/orders/order-panel";
import { ApiError } from "@/lib/api";
import { formatPence } from "@/lib/format";
import { fetchRestaurant, type RestaurantDetail } from "@/lib/listings-api";

export async function RestaurantView({ slug }: { slug: string }) {
  let restaurant: RestaurantDetail | null = null;

  try {
    restaurant = await fetchRestaurant(slug);
  } catch (error) {
    // A missing, draft, pending, rejected or suspended restaurant all give the same 404.
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }
    restaurant = null;
  }

  if (!restaurant) {
    return (
      <div className="mx-auto w-full max-w-4xl px-6 py-16">
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive"
        >
          We could not load this restaurant right now. Please try again in a
          moment.
        </div>
      </div>
    );
  }

  // A category with no visible dishes is not shown.
  const menu = restaurant.categories.filter(
    (category) => category.items.length > 0,
  );
  const place = [restaurant.addressLine, restaurant.postcode, restaurant.city]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pb-16 pt-10">
      <Link
        href="/restaurants"
        className="inline-flex items-center gap-2 text-sm font-medium text-primary-dark underline underline-offset-4"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All restaurants
      </Link>

      <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-start">
      <div className="w-40 shrink-0 sm:w-56">
        <ListingImage
          kind="restaurant"
          src={restaurant.imageUrl}
          alt={`Cover photo for ${restaurant.name}`}
          width={1200}
          sizes="224px"
        />
      </div>

<div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold sm:text-4xl">
          {restaurant.name}
        </h1>
        <DemoBadge name={restaurant.name} />
      </div>

      {restaurant.cuisines.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {restaurant.cuisines.map((cuisine) => (
            <li
              key={cuisine}
              className="rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium"
            >
              {cuisine}
            </li>
          ))}
        </ul>
      ) : null}

      {restaurant.description ? (
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
          {restaurant.description}
        </p>
      ) : null}

      {place ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <MapPin aria-hidden="true" className="size-4 shrink-0" />
          {place}
        </p>
      ) : null}

</div>
      </div>

      <section aria-labelledby="menu-heading" className="mt-10">
        <h2 id="menu-heading" className="text-2xl font-semibold">
          Menu
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose your dishes below the menu.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          The restaurant provides the allergen information for each dish. If you
          have an allergy or intolerance, check every dish and contact the
          restaurant before you order.
        </p>

        {menu.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-muted-foreground">
            This restaurant has not added any dishes yet.
          </p>
        ) : (
          <div className="mt-6 space-y-8">
            {menu.map((category) => (
              <div key={category.id}>
                <h3 className="text-xl font-semibold">{category.name}</h3>
                <ul className="mt-3 divide-y divide-border rounded-2xl border border-border bg-card">
                  {category.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-4 p-4"
                    >
                      <DishThumb imageUrl={item.imageUrl} name={item.name} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{item.name}</p>
                        {item.description ? (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {item.description}
                          </p>
                        ) : null}
                        <DishAllergenInfo status={item.allergenStatus} />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold">
                          {formatPence(item.priceInPence)}
                        </p>
                        {item.availability === "SOLD_OUT" ? (
                          <p className="mt-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                            Sold out
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <OrderPanel
        restaurantId={restaurant.id}
        collection={restaurant.acceptsCollection}
        delivery={restaurant.acceptsDelivery}
        paused={restaurant.ordersPaused}
        dishes={menu
          .flatMap((category) => category.items)
          .filter((item) => item.availability === "AVAILABLE")
          .map(({ id, name, priceInPence }) => ({ id, name, priceInPence }))}
      />
    </div>
  );
}