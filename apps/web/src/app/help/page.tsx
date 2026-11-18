import type { Metadata } from "next";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Help and FAQs",
  description: "Answers to common questions about ordering food and booking home chefs.",
};

// Placeholder wording for the project owner to approve. Every answer describes
// only how the platform is designed to work. Nothing here promises fees,
// delivery times or refund periods, because those have not been decided yet.
const faqs = [
  {
    question: "What is the difference between ordering food and booking a home chef?",
    answer:
      "Ordering food means buying dishes from a restaurant's menu. Booking a home chef means sending a request to a professional chef who comes to your home to cook for an event. They are separate services with separate steps.",
  },
  {
    question: "How do I book a home chef?",
    answer:
      "Open a chef's profile and send a booking request with your date, time, location, number of guests, preferred dishes and any dietary needs. The chef can accept, decline or suggest changes. You approve the final details and price, then pay to confirm.",
  },
  {
    question: "When is my chef booking confirmed?",
    answer:
      "A booking is confirmed only after your payment has been verified.",
  },
  {
    question: "What if something goes wrong with a booking?",
    answer:
      "After the chef marks the job as completed, you can confirm that it went well or raise a dispute. We do not treat a booking as satisfactory just because you have not replied.",
  },
  {
    question: "How does a restaurant or chef join?",
    answer:
      "They create an account and submit an application. We review it before their profile is shown to customers.",
  },
  {
    question: "Can I use one account for everything?",
    answer:
      "Yes. You have one account. Customers can order and book with it, and an approved restaurant owner or home chef uses the same login.",
  },
  {
    question: "What about fees, delivery times and refunds?",
    answer:
      "We have not published these yet. Full details will appear here before we launch.",
  },
];

export default function HelpPage() {
  return (
    <>
      <PageIntro
        eyebrow="Help"
        title="Help and frequently asked questions"
      />

      <div className="mx-auto w-full max-w-3xl space-y-3 px-6 pb-12">
        {faqs.map((faq) => (
          <details
            key={faq.question}
            className="group rounded-2xl border border-border bg-card p-5 open:shadow-sm"
          >
            <summary className="cursor-pointer list-none font-semibold marker:content-none">
              {faq.question}
            </summary>
            <p className="mt-3 text-muted-foreground">{faq.answer}</p>
          </details>
        ))}
      </div>
    </>
  );
}