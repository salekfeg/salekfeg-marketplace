import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Administration",
  // Private page: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <>
      <PageIntro
        eyebrow="Administration"
        title="Applications"
        text="Review restaurants and home visit chefs that want to join the marketplace. Every decision is recorded in the audit log."
      />
      <div className="mx-auto w-full max-w-5xl px-6 pb-16">
        <AdminDashboard />
      </div>
    </>
  );
}