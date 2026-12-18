import type { Metadata } from "next";
import Link from "next/link";
import { BookingList } from "@/components/bookings/booking-list";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Booking requests",
  robots: { index: false, follow: false },
};

export default function BookingsPage() {
  return (
    <>
      <PageIntro eyebrow="Chef dashboard" title="Booking requests" text="Reply within 48 hours or the request expires." />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link href="/dashboard/chef" className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4">
          Back to your chef profile
        </Link>
        <BookingList as="chef" />
      </div>
    </>
  );
}
