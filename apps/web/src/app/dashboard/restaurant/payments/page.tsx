import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { PaymentsSetup } from "@/components/restaurant/payments-setup";

export const metadata: Metadata = {
  title: "Payments",
  robots: { index: false, follow: false },
};

export default function PaymentsPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Payments"
        text="Agree to the commission terms and set up how you are paid."
      />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link
          href="/dashboard/restaurant"
          className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4"
        >
          Back to your restaurant
        </Link>
        <PaymentsSetup />
      </div>
    </>
  );
}
