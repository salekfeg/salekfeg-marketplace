import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";
import { Steps } from "@/components/sections/steps";
import { homeContent } from "@/config/home";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "How to order from a restaurant, and how to book a professional home chef.",
};

// Placeholder wording for the project owner to approve. It only describes
// steps the platform is designed to have. It makes no promises about fees,
// delivery times or refunds, because those have not been decided yet.
const chefNotes = [
  "The chef can accept your request, decline it, or suggest changes to the date, details or price.",
  "If the chef suggests changes, you review them before anything is agreed.",
  "You approve the final details and price before you pay.",
  "Your booking is confirmed only after your payment has been verified.",
  "After the event, you confirm everything went well, or tell us if something went wrong.",
];

export default function HowItWorksPage() {
  return (
    <>
      <PageIntro
        eyebrow="How it works"
        title="Two services, two simple journeys."
        text="Ordering food from a restaurant and booking a home chef work differently, so we keep them separate."
      />

      <div className="mx-auto grid w-full max-w-6xl gap-12 px-6 pb-12 md:grid-cols-2">
        <Steps
          heading="Ordering from a restaurant"
          steps={homeContent.restaurantSteps}
        />
        <Steps
          heading="Booking a home chef"
          steps={homeContent.chefSteps}
        />
      </div>

      <section className="border-y border-border bg-card">
        <div className="mx-auto w-full max-w-6xl px-6 py-12">
          <h2 className="text-2xl font-semibold">
            Good to know about home chef bookings
          </h2>
          <ul className="mt-5 max-w-2xl list-disc space-y-3 pl-6 text-muted-foreground">
            {chefNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
            Details about cancellations and refunds will be published here before
            we launch.
          </p>
        </div>
      </section>
    </>
  );
}