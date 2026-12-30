"use client";

import { CalendarCheck, ChefHat, ReceiptText, ShieldCheck, Store, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/auth/auth-provider";

// Shortcuts on the Account page. Only shown to logged-in users.
export function AccountLinks() {
  const { status, user } = useAuth();
  if (status !== "authenticated" || !user) return null;

  // Administrators use a separate account, so they see the admin link and nothing else here.
  if (user.roles.includes("ADMIN")) {
    return (
      <Shortcut Icon={ShieldCheck} title="Administration" text="Review applications, orders and payouts.">
        <Go href="/admin" Icon={ShieldCheck}>Go to administration</Go>
      </Shortcut>
    );
  }

  const isOwner = user.roles.includes("RESTAURANT_OWNER");
  const isChef = user.roles.includes("HOME_CHEF");

  return (
    <>
      <Shortcut Icon={ReceiptText} title="Orders and bookings">
        <Go href="/orders" Icon={ReceiptText}>Your orders</Go>
        <Go href="/bookings" Icon={CalendarCheck}>Your bookings</Go>
      </Shortcut>
      <Shortcut
        Icon={Store}
        title="Your restaurant"
        text={isOwner ? "Manage your restaurant." : "List your restaurant, or check your application."}
      >
        <Go href="/dashboard/restaurant" Icon={Store}>
          {isOwner ? "Go to your restaurant" : "Restaurant application"}
        </Go>
      </Shortcut>
      <Shortcut
        Icon={ChefHat}
        title="Your home visit chef profile"
        text={isChef ? "Manage your chef profile." : "Offer your cooking, or check your application."}
      >
        <Go href="/dashboard/chef" Icon={ChefHat}>
          {isChef ? "Go to your profile" : "Chef application"}
        </Go>
      </Shortcut>
    </>
  );
}

function Shortcut({ Icon, title, text, children }: { Icon: LucideIcon; title: string; text?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <Icon aria-hidden="true" className="size-5 shrink-0" />
        {title}
      </h2>
      {text ? <p className="mt-2 text-sm text-muted-foreground">{text}</p> : null}
      <div className="mt-4 flex flex-wrap gap-3">{children}</div>
    </section>
  );
}

function Go({ href, Icon, children }: { href: string; Icon: LucideIcon; children: ReactNode }) {
  return (
    <Button asChild variant="outline" className="h-10 rounded-full px-5">
      <Link href={href}>
        <Icon aria-hidden="true" className="size-4" />
        {children}
      </Link>
    </Button>
  );
}
