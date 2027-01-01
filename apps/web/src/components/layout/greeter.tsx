"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

const SEEN = "salekfeg-greeted";

// A small chef in the corner. It says hello once per browser; after that it waits to be clicked.
export function Greeter() {
  const [open, setOpen] = useState(false);
  const [waving, setWaving] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SEEN)) return;
    } catch {
      return; // storage is blocked: stay quiet rather than greet on every page
    }
    const hello = setTimeout(() => {
      setOpen(true);
      setWaving(true);
    }, 1500);
    return () => clearTimeout(hello);
  }, []);

  function close() {
    setOpen(false);
    setWaving(false);
    try {
      window.localStorage.setItem(SEEN, "1");
    } catch {}
  }

  return (
    <div
      className="fixed right-4 z-40 flex flex-col items-end gap-2"
      style={{ bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" }}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      {open ? (
        <div className="w-64 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">Hello! Hungry?</p>
            <button type="button" aria-label="Close" onClick={close}>
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <ul className="mt-2 space-y-2 text-sm">
            {[
              ["/restaurants", "Order from a restaurant"],
              ["/chefs", "Book a home visit chef"],
              ["/how-it-works", "See how it works"],
            ].map(([href, label]) => (
              <li key={href}>
                <Link href={href} onClick={close} className="block rounded-lg border border-border px-3 py-2 hover:bg-muted">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button
        type="button"
        aria-label="Need a hand?"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="rounded-full border border-border bg-card p-2 text-foreground shadow-lg transition-transform motion-safe:hover:scale-110"
      >
        <svg aria-hidden="true" viewBox="0 0 64 64" className="size-12">
          <g fill="var(--card)" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">
            {/* chef's hat and face */}
            <path d="M20 24c-8 0-9-12 1-12 1-10 21-10 22 0 10 0 9 12 1 12v6H20z" />
            <circle cx="32" cy="43" r="14" />
          </g>
          <path d="M27 40v1M37 40v1M26 48q6 5 12 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          {/* the waving hand */}
          <g className={waving ? "greeter-wave" : ""} style={{ transformOrigin: "52px 54px" }}>
            <path d="M52 54v-9M52 45l-4-5M52 45v-7M52 45l4-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </g>
        </svg>
      </button>
    </div>
  );
}
