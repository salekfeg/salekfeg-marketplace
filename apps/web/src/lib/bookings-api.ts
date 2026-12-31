export type Booking = {
  reference: string;
  status: "REQUESTED" | "QUOTED" | "AWAITING_PAYMENT" | "DECLINED" | "CANCELLED" | "EXPIRED";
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
  ingredientsInPence: number;
  declineReason: string | null;
};

export const BOOKING_STATUS: Record<Booking["status"], string> = {
  REQUESTED: "Waiting for the chef",
  QUOTED: "Price ready for your approval",
  AWAITING_PAYMENT: "Approved, payment coming soon",
  DECLINED: "Declined by the chef",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};
