import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { MenuEditor } from "@/components/menu/menu-editor";

export const metadata: Metadata = {
  title: "Your menu",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function MenuPage() {
  return (
    <>
      <PageIntro
        eyebrow="Restaurant dashboard"
        title="Your menu"
        text="Add categories and dishes, set prices in pounds, and mark dishes as sold out."
      />
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 pb-16">
        <Link
          href="/dashboard/restaurant"
          className="inline-block text-sm font-medium text-primary-dark underline underline-offset-4"
        >
          Back to your restaurant
        </Link>
        <MenuEditor />
      </div>
    </>
  );
}