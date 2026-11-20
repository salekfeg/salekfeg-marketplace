import type { Metadata } from "next";
import { Suspense } from "react";
import { ChefsContent } from "@/components/chefs/chefs-content";
import { PageIntro } from "@/components/layout/page-intro";
import { ListingSkeleton } from "@/components/listings/listing-skeleton";

export const metadata: Metadata = {
  title: "Home chefs",
  description:
    "Find a professional home chef to cook African, Caribbean and Black diaspora food at your home.",
};

export default function ChefsPage(props: PageProps<"/chefs">) {
  return (
    <>
      <PageIntro
        eyebrow="Home chefs"
        title="A chef for your next gathering"
        text="Find a professional home chef to cook at your home for a birthday, family gathering or private event."
      />
      <div className="mx-auto w-full max-w-6xl px-6 pb-16">
        {/* searchParams is request-time data, so it is read inside a Suspense boundary. */}
        <Suspense fallback={<ListingSkeleton />}>
          <ChefsContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}