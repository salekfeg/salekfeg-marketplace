import type { Metadata } from "next";
import { AccountLinks } from "@/components/account/account-links";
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
      <div className="mx-auto w-full max-w-3xl space-y-6 px-6 pb-16">
        <AccountView />
        <AccountLinks />
      </div>
    </>
  );
}