import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/layout/legal-page";

export const metadata: Metadata = { title: "Terms and conditions" };

const SECTIONS: LegalSection[] = [
  ["Who we are", "Salekfeg Marketplace is run by SALEKFEG TECHNOLOGY LIMITED (company number 17410016), 6 Seathwaite Close, Middleton, Manchester, England, M24 5YB, support@salekfeg.com, (+44) 1619 483 390."],
  ["What we do", "We provide an online marketplace where you can order food from independent restaurants and book independent home visit chefs.", "The restaurant or chef prepares the food or provides the visit and is responsible for it. [Legal adviser to confirm whether Salekfeg acts as their agent, and what Salekfeg itself is responsible for.] Nothing in these terms limits your rights under consumer law."],
  ["Your account", "You must be at least [18] and give accurate details. Confirm your email before ordering, booking or applying. Keep your password and backup codes private. We may suspend an account used for fraud or abuse."],
  ["Orders", "Prices are in pounds and shown before you pay, including any delivery fee. Your order is sent to the restaurant once payment is confirmed. It may reject the order, or the order may expire if it does not answer in time, and you are then refunded."],
  ["Home visit chef bookings", "You send a request, the chef quotes a total price, and the booking is confirmed only when you pay it. Say whether you have the ingredients; if you do not, the chef buys them and shows that cost separately.", "You must provide a safe place to cook with working equipment, and tell the chef about allergies before the visit."],
  ["Allergies and food safety", "Restaurants and chefs are responsible for allergen information and food hygiene. If you have an allergy, check with them before you order or book."],
  ["Restaurants and chefs", "You must hold every registration, licence and insurance the law requires, describe your food accurately, and be entitled to the photos you upload.", "Salekfeg keeps 10% of the food price for restaurant orders, and 10% of the cooking price (not ingredients) for chef bookings. The balance is paid through Stripe after completion is confirmed, or after 48 hours with no problem reported, and our approval. [State who bears Stripe fees, refunds and disputes.]"],
  ["Payments", "Payments are processed by Stripe. We do not store your card details. Do not arrange payment outside the platform for a booking made through it."],
  ["Liability", "[Legal adviser to draft. It must not exclude liability for death or personal injury caused by negligence, for fraud, or your statutory rights.]"],
  ["Changes, complaints and law", "Complaints: contact SALEKFEG TECHNOLOGY LIMITED (company number 17410016), 6 Seathwaite Close, Middleton, Manchester, England, M24 5YB, support@salekfeg.com, (+44) 1619 483 390. We will tell users about important changes to these terms. The law of England and Wales applies, and you keep any protection given by the law where you live."],
];

export default function TermsPage() {
  return <LegalPage title="Terms and conditions" sections={SECTIONS} />;
}
