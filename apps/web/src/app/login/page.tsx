import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { PageIntro } from "@/components/layout/page-intro";
import { safeNextPath } from "@/lib/safe-redirect";
import type { RawSearchParams } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to order food and book home chefs.",
};

// searchParams is request-time data, so it is read inside a Suspense boundary.
async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const raw = await searchParams;
  const next = safeNextPath(raw.next);

  return (
    <>
      {next !== "/" ? (
        <p className="mb-5 text-sm text-muted-foreground">
          Log in to continue.
        </p>
      ) : null}
      <LoginForm next={next} />
    </>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <>
      <PageIntro eyebrow="Log in" title="Welcome back" />
      <div className="mx-auto w-full max-w-xl px-6 pb-16">
        <Suspense
          fallback={
            <p role="status" className="text-muted-foreground">
              Loading...
            </p>
          }
        >
          <LoginContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}