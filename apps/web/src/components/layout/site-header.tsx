import Link from "next/link";
import { MobileMenu } from "@/components/layout/mobile-menu";
import { Button } from "@/components/ui/button";
import { authNav, mainNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";

export function SiteHeader() {
  return (
    <>
      {/* Lets keyboard users jump past the navigation. Only visible when focused. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:font-semibold focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
          {/* A plain text wordmark. This is not an official logo. */}
          <Link
            href="/"
            className="font-heading text-xl font-semibold tracking-tight"
          >
            {siteConfig.name}
          </Link>

          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-1">
              {mainNav.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="rounded-full px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            <Button
              asChild
              variant="ghost"
              className="h-10 rounded-full px-5 text-sm"
            >
              <Link href={authNav.login.href}>{authNav.login.label}</Link>
            </Button>
            <Button asChild className="h-10 rounded-full px-5 text-sm">
              <Link href={authNav.signup.href}>{authNav.signup.label}</Link>
            </Button>
          </div>

          <MobileMenu />
        </div>
      </header>
    </>
  );
}