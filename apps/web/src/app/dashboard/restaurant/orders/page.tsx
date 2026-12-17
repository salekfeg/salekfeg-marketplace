import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { RestaurantOrders } from "@/components/restaurant/restaurant-orders";

export const metadata: Metadata = {
  title: "Orders",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function RestaurantOrdersPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Orders"
        text="Accept new orders within 10 minutes, then update them as you cook."
      />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link
          href="/dashboard/restaurant"
          className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4"
        >
          Back to your restaurant
        </Link>
        <RestaurantOrders />
      </div>
    </>
  );
}