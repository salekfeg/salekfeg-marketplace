import type { Metadata } from "next";
import { AccountView } from "@/components/account/account-view";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Your account",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <>
      <PageIntro eyebrow="Account" title="Your account" />
      <div className="mx-auto w-full max-w-3xl px-6 pb-16">
        <AccountView />
      </div>
    </>
  );
}