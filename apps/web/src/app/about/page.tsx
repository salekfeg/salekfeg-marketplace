import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "About us",
  description: `About ${siteConfig.name}, run by ${siteConfig.company}.`,
};

// Placeholder wording for the project owner to approve.
// It makes no claims about history, team size or results.
const sections = [
  {
    title: "What we are",
    text: `${siteConfig.name} is run by ${siteConfig.company}. It connects customers with independent restaurants and professional home visit chefs.`,
  },
  {
    title: "Who it is for",
    text: "We are starting in the United Kingdom, with a focus on the Black diaspora community, and on making African, Caribbean and other Black diaspora cuisines easy to find.",
  },
  {
    title: "Two services, one place",
    text: "Customers can order food from restaurants, or find and book a professional home visit chef to cook at their home for a birthday, family gathering or private event.",
  },
  {
    title: "For restaurants and chefs",
    text: "Restaurants and home visit chefs apply to join. We review each application before a profile appears on the platform.",
  },
] as const;

export default function AboutPage() {
  return (
    <>
      <PageIntro eyebrow="About us" title={`About ${siteConfig.name}`} />
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-6 pb-12 md:grid-cols-2">
        {sections.map((section) => (
          <section
            key={section.title}
            className="rounded-2xl border border-border bg-card p-6"
          >
            <h2 className="text-xl font-semibold">{section.title}</h2>
            <p className="mt-2 text-muted-foreground">{section.text}</p>
          </section>
        ))}
      </div>
    </>
  );
}