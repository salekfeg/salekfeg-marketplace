import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";
import { DraftNotice } from "@/components/sections/draft-notice";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How personal information is used and protected.",
};

// OUTLINE ONLY. It lists the kinds of data the platform is designed to hold,
// so a qualified person can write the real policy (UK GDPR applies).
// Do not publish without legal review.
const outline = [
  "Who is responsible for your data",
  "What we collect: account details (name, email, phone), addresses, orders, bookings, reviews, and records of sensitive actions on the platform",
  "Passwords: stored only as one-way hashes, never as readable text",
  "Payments: handled by our payment provider, and we never store full card details",
  "Why we use your data and our legal basis for it",
  "Who we share it with, such as restaurants, home chefs and service providers",
  "How long we keep it",
  "Your rights, including access, correction and deletion",
  "Cookies, including the cookie that keeps you logged in",
  "How to contact us about your data",
];

export default function PrivacyPage() {
  return (
    <>
      <PageIntro eyebrow="Legal" title="Privacy policy" />

      <div className="mx-auto w-full max-w-3xl space-y-8 px-6 pb-12">
        <DraftNotice>
          This policy has not been written or reviewed yet. The sections below
          show what it will cover. Please do not rely on this page until it has
          been reviewed by a qualified legal professional.
        </DraftNotice>

        <ol className="list-decimal space-y-2 pl-6 text-muted-foreground">
          {outline.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>

        <p className="text-muted-foreground">
          Questions about your data can be sent to{" "}
          <a
            href={`mailto:${siteConfig.contact.email}`}
            className="font-medium text-primary-dark underline underline-offset-4"
          >
            {siteConfig.contact.email}
          </a>
          .
        </p>
      </div>
    </>
  );
}