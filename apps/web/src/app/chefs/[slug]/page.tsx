import type { Metadata } from "next";
import { Suspense } from "react";
import { ChefView } from "@/components/chefs/chef-view";
import { DetailSkeleton } from "@/components/listings/listing-skeleton";

// A fixed title for now. A title with the chef's name comes later.
export const metadata: Metadata = {
  title: "Home chef",
};

export default function ChefPage({ params }: PageProps<"/chefs/[slug]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      {/* The params promise is awaited inside the boundary, as the Next.js guide shows. */}
      {params.then(({ slug }) => (
        <ChefView slug={slug} />
      ))}
    </Suspense>
  );
}