import Link from "next/link";
import { footerNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-border bg-card">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="font-heading text-xl font-semibold">{siteConfig.name}</p>
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            {siteConfig.tagline}
          </p>
          <address className="mt-5 space-y-1 text-sm not-italic text-muted-foreground">
            <p className="font-semibold text-foreground">SALEKFEG TECHNOLOGY LIMITED</p>
            <p>Registered office: 6 Seathwaite Close, Middleton, Manchester, England, M24 5YB</p>
            <p>
              <a href="tel:+441619483390" className="underline">(+44) 1619 483 390</a>
            </p>
            <p>
              <a href="mailto:support@salekfeg.com" className="underline">support@salekfeg.com</a>
            </p>
            <p>Company number 17410016</p>
          </address>
        </div>

        {footerNav.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="text-sm font-semibold uppercase tracking-widest text-primary-dark">
              {group.title}
            </h2>
            <ul className="mt-4 space-y-2">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-6xl px-6 py-5 text-sm text-muted-foreground">
          &copy; {siteConfig.name}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}