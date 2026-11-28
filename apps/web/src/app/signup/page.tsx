import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignupForm } from "@/components/auth/signup-form";
import { PageIntro } from "@/components/layout/page-intro";
import { safeNextPath } from "@/lib/safe-redirect";
import type { RawSearchParams } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your account to order food and book home visit chefs.",
};

const RESTAURANT_PATH = "/dashboard/restaurant";
const CHEF_PATH = "/dashboard/chef";

// searchParams is request-time data, so it is read inside a Suspense boundary.
async function SignupContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const raw = await searchParams;
  const next = safeNextPath(raw.next);
  const asRestaurant = next === RESTAURANT_PATH;
  const asChef = next === CHEF_PATH;
  const asCustomer = !asRestaurant && !asChef;

  const tabClass = (active: boolean) =>
    `rounded-full px-5 py-2 text-sm font-semibold transition-colors ${
      active ? "bg-primary text-primary-foreground" : "hover:bg-muted"
    }`;

  return (
    <div className="space-y-6">
      <nav
        aria-label="Account type"
        className="flex w-fit flex-wrap gap-1 rounded-3xl border border-border bg-card p-1"
      >
        <Link
          href="/signup"
          aria-current={asCustomer ? "page" : undefined}
          className={tabClass(asCustomer)}
        >
          Customer
        </Link>
        <Link
          href={`/signup?next=${encodeURIComponent(RESTAURANT_PATH)}`}
          aria-current={asRestaurant ? "page" : undefined}
          className={tabClass(asRestaurant)}
        >
          Restaurant owner
        </Link>
        <Link
          href={`/signup?next=${encodeURIComponent(CHEF_PATH)}`}
          aria-current={asChef ? "page" : undefined}
          className={tabClass(asChef)}
        >
          Home Visit Chefs
        </Link>
      </nav>

      {asRestaurant ? (
        <p className="text-sm text-muted-foreground">
          Everyone starts with a customer account. After you log in, you will go
          straight to your restaurant application.
        </p>
      ) : null}
      {asChef ? (
        <p className="text-sm text-muted-foreground">
          Everyone starts with a customer account. After you log in, you will go
          straight to your home visit chef application.
        </p>
      ) : null}

      <SignupForm next={next} />
    </div>
  );
}

export default function SignupPage(props: PageProps<"/signup">) {
  return (
    <>
      <PageIntro
        eyebrow="Sign up"
        title="Create your account"
        text="One account for ordering food, booking home visit chefs, listing your restaurant and offering your cooking."
      />
      <div className="mx-auto w-full max-w-xl px-6 pb-16">
        <Suspense
          fallback={
            <p role="status" className="text-muted-foreground">
              Loading...
            </p>
          }
        >
          <SignupContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}