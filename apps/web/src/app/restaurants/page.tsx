import type { Metadata } from "next";
import { Suspense } from "react";
import { PageIntro } from "@/components/layout/page-intro";
import { ListingSkeleton } from "@/components/listings/listing-skeleton";
import { RestaurantsContent } from "@/components/restaurants/restaurants-content";

export const metadata: Metadata = {
  title: "Restaurants",
  description:
    "Browse restaurants serving African, Caribbean and Black diaspora cuisines.",
};

export default function RestaurantsPage(props: PageProps<"/restaurants">) {
  return (
    <>
      <PageIntro
        eyebrow="Restaurants"
        title="Find your next meal"
        text="Browse restaurants serving African, Caribbean and Black diaspora cuisines."
      />
      <div className="mx-auto w-full max-w-6xl px-6 pb-16">
        {/* searchParams is request-time data, so it is read inside a Suspense boundary. */}
        <Suspense fallback={<ListingSkeleton />}>
          <RestaurantsContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}