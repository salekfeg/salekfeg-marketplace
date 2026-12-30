import { apiRequest } from "@/lib/api";

export type Basket = {
  restaurantId: string;
  fulfilment: "COLLECTION" | "DELIVERY";
  lines: { dishId: string; quantity: number }[];
  deliveryPostcode?: string;
};

export type Totals = {
  subtotalInPence: number;
  deliveryFeeInPence: number;
  serviceFeeInPence: number;
  totalInPence: number;
};

export type Order = {
  reference: string;
  restaurantName: string;
  status: string;
  statusLabel: string;
  statusReason: string | null;
  paymentStatus: string;
  refundedInPartInPence: number;
  receivedConfirmedAt: string | null;
  problemReportedAt: string | null;
  totals: Totals;
  // Only when the customer must pay on a hosted page (Stripe).
  checkoutUrl?: string;
};

export type PaymentMode = "token" | "redirect" | null;

export const quoteOrder = (basket: Basket) =>
  apiRequest<{ totals: Totals; paymentMode: PaymentMode }>("/orders/quote", { method: "POST", body: basket });

export const placeOrder = (body: Record<string, unknown>) =>
  apiRequest<Order>("/orders", { method: "POST", body });

export const listOrders = () => apiRequest<Order[]>("/orders");

export const resumePayment = (reference: string) =>
  apiRequest<Order>(`/orders/${encodeURIComponent(reference)}/resume-payment`, {
    method: "POST",
  });

export const confirmReceived = (reference: string) =>
  apiRequest<Order>(`/orders/${encodeURIComponent(reference)}/confirm-received`, {
    method: "POST",
  });

export const reportProblem = (reference: string, note: string) =>
  apiRequest<Order>(`/orders/${encodeURIComponent(reference)}/report-problem`, {
    method: "POST",
    body: { note },
  });

export const cancelOrder = (reference: string) =>
  apiRequest<Order>(`/orders/${encodeURIComponent(reference)}/cancel`, { method: "POST" });
