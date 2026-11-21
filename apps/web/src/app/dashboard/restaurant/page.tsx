import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";
import { RestaurantApplication } from "@/components/restaurant/restaurant-application";

export const metadata: Metadata = {
  title: "Your restaurant",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function RestaurantDashboardPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Your restaurant"
        text="List your restaurant on the marketplace. We review every application before it is shown to customers."
      />
      <div className="mx-auto w-full max-w-3xl px-6 pb-16">
        <RestaurantApplication />
      </div>
    </>
  );
}