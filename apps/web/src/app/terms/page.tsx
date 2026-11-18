import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";
import { DraftNotice } from "@/components/sections/draft-notice";

export const metadata: Metadata = {
  title: "Terms and conditions",
  description: "The terms for using the marketplace.",
};

// OUTLINE ONLY. These headings describe what the platform does so a qualified
// person can write the real terms. Do not publish without legal review.
const outline = [
  "Who we are and what the marketplace does",
  "Accounts and eligibility",
  "Restaurant orders",
  "Home chef bookings, including requests, price proposals and approval",
  "Payments, platform commission and payouts",
  "Cancellations, refunds and disputes",
  "Reviews and ratings",
  "Rules for restaurants and home chefs",
  "Acceptable use",
  "Our responsibilities and limits",
  "Changes to these terms",
  "Governing law and contact",
];

export default function TermsPage() {
  return (
    <>
      <PageIntro eyebrow="Legal" title="Terms and conditions" />

      <div className="mx-auto w-full max-w-3xl space-y-8 px-6 pb-12">
        <DraftNotice>
          These terms have not been written or reviewed yet. The sections below
          show what they will cover. Please do not rely on this page until it
          has been reviewed by a qualified legal professional.
        </DraftNotice>

        <ol className="list-decimal space-y-2 pl-6 text-muted-foreground">
          {outline.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </div>
    </>
  );
}