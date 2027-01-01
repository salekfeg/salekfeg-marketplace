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
        className="rounded-full border border-border bg-card p-1.5 text-foreground shadow-lg transition-transform motion-safe:hover:scale-110"
      >
        {/* A drawing with its own colours, so it looks the same in any theme. */}
        <svg aria-hidden="true" viewBox="0 0 96 96" className="size-16">
          {/* jacket and neckerchief */}
          <path d="M18 96c2-16 14-22 30-22s28 6 30 22z" fill="#fff" stroke="#e4d5c3" strokeWidth="2" />
          <path d="M37 75l11 13 11-13-11 4z" fill="#d9381e" />
          {/* ears and face */}
          <circle cx="25" cy="54" r="5" fill="#b97a50" />
          <circle cx="71" cy="54" r="5" fill="#b97a50" />
          <circle cx="48" cy="54" r="23" fill="#c98a5e" />
          <circle cx="34" cy="61" r="4.5" fill="#e8706a" opacity="0.55" />
          <circle cx="62" cy="61" r="4.5" fill="#e8706a" opacity="0.55" />
          {open ? (
            <>
              {/* happy closed eyes and a big smile */}
              <path d="M36 51q4-5 8 0M52 51q4-5 8 0" fill="none" stroke="#2b1a12" strokeWidth="3" strokeLinecap="round" />
              <path d="M36 61q12 18 24 0z" fill="#7a1f1a" />
              <path d="M39 62h18q-2 4-9 4t-9-4z" fill="#fff" />
            </>
          ) : (
            <>
              <circle cx="40" cy="51" r="3" fill="#2b1a12" />
              <circle cx="56" cy="51" r="3" fill="#2b1a12" />
              <circle cx="41" cy="50" r="1" fill="#fff" />
              <circle cx="57" cy="50" r="1" fill="#fff" />
              <path d="M40 64q8 7 16 0" fill="none" stroke="#2b1a12" strokeWidth="3" strokeLinecap="round" />
            </>
          )}
          {/* the chef's cap: three soft puffs over a red band */}
          <path d="M28 33C14 35 10 16 25 14c1-10 17-15 23-6 6-9 22-4 23 6 15 2 11 21-3 19z" fill="#fff7e8" stroke="#f0a43c" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M36 16q-3 7 0 15M60 16q3 7 0 15" fill="none" stroke="#f3c77f" strokeWidth="2" strokeLinecap="round" />
          <rect x="27" y="30" width="42" height="10" rx="4" fill="#d9381e" />
          <path d="M31 35h34" stroke="#ffd166" strokeWidth="2" strokeLinecap="round" strokeDasharray="4 4" />
          {/* the waving hand */}
          <g className={waving ? "greeter-wave" : ""} style={{ transformOrigin: "82px 82px" }}>
            <path d="M82 70v-8M76 72l-3-7M88 72l3-7" stroke="#c98a5e" strokeWidth="5" strokeLinecap="round" />
            <circle cx="82" cy="75" r="8" fill="#c98a5e" />
          </g>
        </svg>
      </button>
    </div>
  );
}
