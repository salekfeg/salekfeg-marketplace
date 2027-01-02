import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/layout/legal-page";

export const metadata: Metadata = { title: "Refunds and cancellations" };

const SECTIONS: LegalSection[] = [
  ["No automatic 14-day cancellation", "Freshly prepared food, and catering booked for a specific date, are generally not covered by the 14-day right to cancel for online purchases. The rules below apply, and your other legal rights are not affected."],
  ["Restaurant orders: cancelling", "You can cancel in My orders until the restaurant accepts the order, and you are refunded in full. After that, contact us."],
  ["Restaurant orders: problems", "If food is missing, wrong or not delivered, use Report a problem as soon as possible, ideally within 48 hours. Depending on what happened we refund all or part of the price."],
  ["Chef bookings: before payment", "You can cancel free of charge before you pay."],
  ["Chef bookings: after payment", "To cancel, use Report a problem or ask to cancel on the booking. With at least [number] days of notice you get a full refund. With less notice: [refund amount, and treatment of ingredients already bought].", "If the chef cancels, you are refunded in full. If the chef does not arrive or there is a serious problem, report it and we will review it."],
  ["How refunds are paid", "Refunds go back to the card or method you paid with, normally within 5 to 10 working days, depending on your bank."],
];

export default function RefundsPage() {
  return <LegalPage title="Refunds and cancellations" sections={SECTIONS} />;
}
