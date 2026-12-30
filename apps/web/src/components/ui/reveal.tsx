"use client";

import { useEffect, useRef, type ReactNode } from "react";

const START = { left: "translateX(-48px)", right: "translateX(48px)", up: "translateY(32px)" };

// Slides its content in the first time it is scrolled into view. It stays put for anyone who
// has asked their device to reduce motion.
export function Reveal({ from = "up", className, children }: { from?: keyof typeof START; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Hide only what is still below the screen, so nothing visible blinks.
    if (element.getBoundingClientRect().top > window.innerHeight) element.style.opacity = "0";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        element.style.opacity = "";
        element.animate(
          [{ opacity: 0, transform: START[from] }, { opacity: 1, transform: "none" }],
          { duration: 700, easing: "ease-out" },
        );
        observer.disconnect();
      },
      { threshold: 0.15 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [from]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
