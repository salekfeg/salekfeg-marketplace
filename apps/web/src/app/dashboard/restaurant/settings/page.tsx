import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { OrderingSettings } from "@/components/restaurant/ordering-settings";

export const metadata: Metadata = {
  title: "Delivery settings",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function SettingsPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Delivery settings"
        text="Choose how customers get their food."
      />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link
          href="/dashboard/restaurant"
          className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4"
        >
          Back to your restaurant
        </Link>
        <OrderingSettings />
      </div>
    </>
  );
}