import Link from "next/link";
import { PageIntro } from "@/components/layout/page-intro";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <>
      <PageIntro
        eyebrow="404"
        title="We could not find that page"
        text="The page may have moved, or it may not be available."
      />
      <div className="mx-auto w-full max-w-6xl px-6 pb-16">
        <Button asChild className="h-11 rounded-full px-6">
          <Link href="/">Back to the homepage</Link>
        </Button>
      </div>
    </>
  );
}