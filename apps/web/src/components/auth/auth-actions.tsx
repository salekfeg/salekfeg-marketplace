"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { authNav } from "@/config/navigation";

// The Log in / Sign up buttons, or the logged-in user's name and a Log out button.
// Used by the desktop header and by the mobile menu.
export function AuthActions({
  layout,
  onNavigate,
}: {
  layout: "desktop" | "mobile";
  onNavigate?: () => void;
}) {
  const { status, user, signOut } = useAuth();
  const router = useRouter();
  const mobile = layout === "mobile";
  const buttonClass = mobile
    ? "h-11 rounded-full text-base"
    : "h-10 rounded-full px-5 text-sm";
  const groupClass = mobile
    ? "flex flex-col gap-3"
    : "flex items-center gap-2";

  if (status === "loading") {
    // Reserves the space so the header does not jump when the answer arrives.
    return <div aria-hidden="true" className={mobile ? "h-11" : "h-10 w-44"} />;
  }

  if (status === "authenticated" && user) {
    return (
      <div className={groupClass}>
        <Link
          href="/account"
          onClick={onNavigate}
          className={
            mobile
              ? "rounded-lg px-2 py-2 text-lg font-medium hover:bg-muted"
              : "rounded-full px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
          }
        >
          Hi, {user.firstName}
        </Link>
        <Button
          type="button"
          variant="outline"
          className={buttonClass}
          onClick={async () => {
            await signOut();
            onNavigate?.();
            router.push("/");
          }}
        >
          Log out
        </Button>
      </div>
    );
  }

  return (
    <div className={groupClass}>
      <Button
        asChild
        variant={mobile ? "outline" : "ghost"}
        className={buttonClass}
      >
        <Link href={authNav.login.href} onClick={onNavigate}>
          {authNav.login.label}
        </Link>
      </Button>
      <Button asChild className={buttonClass}>
        <Link href={authNav.signup.href} onClick={onNavigate}>
          {authNav.signup.label}
        </Link>
      </Button>
    </div>
  );
}