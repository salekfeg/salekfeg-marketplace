import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { OpeningHoursEditor } from "@/components/restaurant/opening-hours-editor";

export const metadata: Metadata = {
  title: "Opening hours",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function HoursPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Opening hours"
        text="Tick the days you are open and set the times (UK time)."
      />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link
          href="/dashboard/restaurant"
          className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4"
        >
          Back to your restaurant
        </Link>
        <OpeningHoursEditor />
      </div>
    </>
  );
}