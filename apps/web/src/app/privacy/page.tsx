import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/layout/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };

const SECTIONS: LegalSection[] = [
  ["Who is responsible for your data", "The data controller is SALEKFEG TECHNOLOGY LIMITED (company number 17410016), 6 Seathwaite Close, Middleton, Manchester, England, M24 5YB, support@salekfeg.com, (+44) 1619 483 390."],
  ["What we collect", "Account details: name, email and a protected (hashed) password, and two-step sign-in data if you turn it on.", "Orders and bookings: phone number, address, items, notes (which may mention allergies), amounts and problem reports.", "Restaurants and chefs: business or profile details, photos, food safety declaration, Stripe account reference, and for chefs whether they are online now.", "Technical data: sign-in sessions, IP address and an audit record of important actions."],
  ["Why we use it, and our lawful basis", "To run your account, orders, bookings and payments (contract). To keep the platform secure and prevent fraud (legitimate interests). To keep financial records (legal obligation). [Adviser to confirm the basis and condition for any health information such as allergies.]"],
  ["Who we share it with", "The restaurant or chef for your order or booking. A chef sees your full address and phone number only after you pay.", "Our service providers: Stripe (payments and identity checks), Cloudinary (photos), Resend (email) and [hosting and database provider]. Authorities where the law requires it. We do not sell your data."],
  ["Transfers outside the UK", "Some providers process data outside the UK. [Confirm each provider and the safeguard used.]"],
  ["How long we keep it", "[Set periods for accounts, orders, financial records, audit logs and unsuccessful applications.]"],
  ["Cookies and browser storage", "We use a sign-in cookie that the site needs, and store small items in your browser, such as your basket and whether you closed the greeting. We do not use advertising or analytics cookies. [Confirm before launch.]"],
  ["Your rights", "You can ask for a copy of your data, correction, deletion, restriction or transfer, and object to some uses. Email support@salekfeg.com."],
  ["Complaints", "Tell us first at support@salekfeg.com. We will acknowledge a data protection complaint within 30 days, look into it without undue delay and tell you the outcome. You can also complain to the Information Commissioner’s Office at ico.org.uk."],
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy" sections={SECTIONS} />;
}
