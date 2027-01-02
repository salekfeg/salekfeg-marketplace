import { ChefHat, CircleHelp, Store } from "lucide-react";

// All site navigation lives here, so the header, mobile menu and footer stay in sync.
export const mainNav = [
  { label: "Restaurants", icon: Store, href: "/restaurants" },
  { label: "Home Visit Chefs", icon: ChefHat, href: "/chefs" },
  { label: "How it works", icon: CircleHelp, href: "/how-it-works" },
] as const;

export const authNav = {
  login: { label: "Log in", href: "/login" },
  signup: { label: "Sign up", href: "/signup" },
} as const;

export const footerNav = [
  {
    title: "Explore",
    links: [
      { label: "Restaurants", href: "/restaurants" },
      { label: "Home Visit Chefs", href: "/chefs" },
      { label: "How it works", href: "/how-it-works" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About us", href: "/about" },
      { label: "Contact", href: "/contact" },
      { label: "Help and FAQs", href: "/help" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms and conditions", href: "/terms" },
      { label: "Privacy policy", href: "/privacy" },
      { label: "Refunds and cancellations", href: "/refunds" },
    ],
  },
] as const;