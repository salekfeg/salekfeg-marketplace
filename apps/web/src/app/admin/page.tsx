import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { TwoFactorGate } from "@/components/admin/two-factor-gate";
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
        title="Administration"
        text="Review applications, look up orders and bookings, and step in when something goes wrong. Every decision is recorded in the audit log."
      />
      <div className="mx-auto w-full max-w-5xl px-6 pb-16">
        <TwoFactorGate required>
          <AdminDashboard />
        </TwoFactorGate>
      </div>
    </>
  );
}