export type Booking = {
  reference: string;
  status: "REQUESTED" | "QUOTED" | "AWAITING_PAYMENT" | "CONFIRMED" | "COMPLETED" | "DECLINED" | "CANCELLED" | "EXPIRED";
  packageName: string;
  chefName: string;
  date: string;
  time: string;
  guests: number;
  customerName: string;
  customerPhone: string | null;
  addressLine: string | null;
  postcode: string;
  note: string | null;
  priceInPence: number | null;
  hasIngredients: boolean;
  paidAt: string | null;
  customerConfirmedAt: string | null;
  problemReportedAt: string | null;
  ingredientsInPence: number;
  declineReason: string | null;
};

export const BOOKING_STATUS: Record<Booking["status"], string> = {
  REQUESTED: "Waiting for the chef",
  QUOTED: "Price ready for your approval",
  CONFIRMED: "Paid and confirmed",
  COMPLETED: "Visit done",
  AWAITING_PAYMENT: "Approved, waiting for payment",
  DECLINED: "Declined by the chef",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};
