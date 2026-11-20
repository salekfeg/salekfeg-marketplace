import type { Metadata } from "next";
import { Suspense } from "react";
import { DetailSkeleton } from "@/components/listings/listing-skeleton";
import { RestaurantView } from "@/components/restaurants/restaurant-view";

// A fixed title for now. A title with the restaurant's name comes later.
export const metadata: Metadata = {
  title: "Restaurant",
};

export default function RestaurantPage({
  params,
}: PageProps<"/restaurants/[slug]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      {/* The params promise is awaited inside the boundary, as the Next.js guide shows. */}
      {params.then(({ slug }) => (
        <RestaurantView slug={slug} />
      ))}
    </Suspense>
  );
}