import type { Metadata } from "next";
import Link from "next/link";
import { BookingList } from "@/components/bookings/booking-list";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "My bookings",
  robots: { index: false, follow: false },
};

export default function BookingsPage() {
  return (
    <>
      <PageIntro eyebrow="Your account" title="My bookings" text="Chefs reply with a final price. Nothing is charged yet." />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link href="/account" className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4">
          Back to your account
        </Link>
        <BookingList as="customer" />
      </div>
    </>
  );
}
