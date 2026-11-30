import type { Metadata } from "next";
import { ChefApplication } from "@/components/chef/chef-application";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Your home visit chef profile",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function ChefDashboardPage() {
  return (
    <>
      <PageIntro
        eyebrow="Home visit chef dashboard"
        title="Your home visit chef profile"
        text="Join the marketplace as a professional home visit chef. We review every application before a profile is shown to customers."
      />
      <div className="mx-auto w-full max-w-3xl px-6 pb-16">
        <ChefApplication />
      </div>
    </>
  );
}