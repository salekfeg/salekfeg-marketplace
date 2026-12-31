import { ChefPresence } from "@/components/chef/chef-presence";
import Link from "next/link";
import { AuthActions } from "@/components/auth/auth-actions";
import { MobileMenu } from "@/components/layout/mobile-menu";
import { mainNav } from "@/config/navigation";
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
      <ChefPresence />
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
                    className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
                  >
                    <item.icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="hidden md:block">
            <AuthActions layout="desktop" />
          </div>

          <MobileMenu />
        </div>
      </header>
    </>
  );
}