"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";

// Shortcuts on the Account page. Only shown to logged-in users.
export function AccountLinks() {
  const { status, user } = useAuth();
  if (status !== "authenticated" || !user) return null;

  // Administrators use a separate account, so they see the admin link and nothing else here.
  if (user.roles.includes("ADMIN")) {
    return (
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Administration</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Review restaurant and home visit chef applications.
        </p>
        <Link
          href="/admin"
          className="mt-3 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          Go to administration
        </Link>
      </section>
    );
  }

  const isOwner = user.roles.includes("RESTAURANT_OWNER");
  const isChef = user.roles.includes("HOME_CHEF");

  return (
    <>
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Your orders</h2>
        <Link
          href="/orders"
          className="mt-3 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          See your orders
        </Link>
        <Link
          href="/bookings"
          className="ml-4 mt-3 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          See your bookings
        </Link>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Your restaurant</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isOwner
            ? "Manage your restaurant."
            : "List your restaurant on the marketplace, or check the status of your application."}
        </p>
        <Link
          href="/dashboard/restaurant"
          className="mt-3 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          {isOwner ? "Go to your restaurant" : "Restaurant application"}
        </Link>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">Your home visit chef profile</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isChef
            ? "Manage your home visit chef profile."
            : "Offer your cooking as a home visit chef, or check the status of your application."}
        </p>
        <Link
          href="/dashboard/chef"
          className="mt-3 inline-block font-medium text-primary-dark underline underline-offset-4"
        >
          {isChef ? "Go to your profile" : "Home visit chef application"}
        </Link>
      </section>
    </>
  );
}