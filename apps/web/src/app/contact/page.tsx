import type { Metadata } from "next";
import { Mail, Phone } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "Contact",
  description: `How to contact ${siteConfig.name}.`,
};

export default function ContactPage() {
  const { email, phone } = siteConfig.contact;

  return (
    <>
      <PageIntro
        eyebrow="Contact"
        title="Get in touch"
        text="Questions about an order, a booking, or joining as a restaurant or chef? Reach us using the details below."
      />

      <div className="mx-auto grid w-full max-w-6xl gap-6 px-6 pb-12 md:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-6">
          <Mail aria-hidden="true" className="size-7 text-primary-dark" />
          <h2 className="mt-4 text-xl font-semibold">Email</h2>
          <p className="mt-2">
            <a
              href={`mailto:${email}`}
              className="font-medium text-primary-dark underline underline-offset-4"
            >
              {email}
            </a>
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <Phone aria-hidden="true" className="size-7 text-primary-dark" />
          <h2 className="mt-4 text-xl font-semibold">Phone</h2>
          <p className="mt-2">
            <a
              href={`tel:${phone}`}
              className="font-medium text-primary-dark underline underline-offset-4"
            >
              {phone}
            </a>
          </p>
        </section>
      </div>
    </>
  );
}