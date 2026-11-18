"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authNav, mainNav } from "@/config/navigation";

// The menu for phones and small tablets. The desktop navigation lives in SiteHeader.
export function MobileMenu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // Pressing Escape closes the menu.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="md:hidden">
      <Button
        type="button"
        variant="ghost"
        className="size-11 rounded-full"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <X className="size-6" /> : <Menu className="size-6" />}
      </Button>

      <div
        id={panelId}
        hidden={!open}
        className="absolute inset-x-0 top-full border-b border-border bg-background px-6 pb-6 pt-2 shadow-lg"
      >
        <nav aria-label="Mobile">
          <ul className="flex flex-col">
            {mainNav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={close}
                  className="block rounded-lg px-2 py-3 text-lg font-medium hover:bg-muted"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-4 flex flex-col gap-3">
          <Button
            asChild
            variant="outline"
            className="h-11 rounded-full text-base"
          >
            <Link href={authNav.login.href} onClick={close}>
              {authNav.login.label}
            </Link>
          </Button>
          <Button asChild className="h-11 rounded-full text-base">
            <Link href={authNav.signup.href} onClick={close}>
              {authNav.signup.label}
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}