import { allergenLabel, normaliseAllergens } from '../common/allergens.js';
import type {
  OrderFulfilment,
  OrderStatus,
  PaymentStatus,
} from '../generated/prisma/client.js';

// The columns a CUSTOMER may read about their own order. This list is the privacy boundary: the
// customer id, the payment reference and provider, the commission and the restaurant id are not on it.
export const customerOrderSelect = {
  reference: true,
  restaurantName: true,
  status: true,
  paymentStatus: true,
  fulfilment: true,
  customerName: true,
  customerPhone: true,
  deliveryAddressLine: true,
  deliveryCity: true,
  deliveryPostcode: true,
  note: true,
  subtotalInPence: true,
  deliveryFeeInPence: true,
  serviceFeeInPence: true,
  totalInPence: true,
  statusReason: true,
  placedAt: true,
  estimatedReadyAt: true,
  completedAt: true,
  customerConfirmedAt: true,
  problemReportedAt: true,
  createdAt: true,
  // Only the refunded amount, never the payment's Stripe references.
  payments: {
    where: { status: 'PARTIALLY_REFUNDED' },
    select: { refundedInPence: true },
  },
  items: {
    select: {
      id: true,
      name: true,
      unitPriceInPence: true,
      quantity: true,
      lineTotalInPence: true,
      allergens: true,
    },
  },
} as const;

export interface CustomerOrderRow {
  reference: string;
  restaurantName: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfilment: OrderFulfilment;
  customerName: string;
  customerPhone: string;
  deliveryAddressLine: string | null;
  deliveryCity: string | null;
  deliveryPostcode: string | null;
  note: string | null;
  subtotalInPence: number;
  deliveryFeeInPence: number;
  serviceFeeInPence: number;
  totalInPence: number;
  statusReason: string | null;
  placedAt: Date | null;
  estimatedReadyAt: Date | null;
  completedAt: Date | null;
  customerConfirmedAt: Date | null;
  problemReportedAt: Date | null;
  createdAt: Date;
  payments?: Array<{ refundedInPence: number }>;
  items: Array<{
    id: string;
    name: string;
    unitPriceInPence: number;
    quantity: number;
    lineTotalInPence: number;
    allergens: string[];
  }>;
}

// What the customer reads. A cancelled order whose payment failed says so plainly.
export function customerStatusLabel(
  status: OrderStatus,
  paymentStatus: PaymentStatus,
  fulfilment: OrderFulfilment,
): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Waiting for payment';
    case 'PLACED':
      return 'Waiting for the restaurant';
    case 'ACCEPTED':
      return 'Accepted by the restaurant';
    case 'PREPARING':
      return 'Being prepared';
    case 'READY':
      return fulfilment === 'DELIVERY'
        ? 'Ready, waiting to be delivered'
        : 'Ready for collection';
    case 'OUT_FOR_DELIVERY':
      return 'Out for delivery';
    case 'COMPLETED':
      return 'Completed';
    case 'REJECTED':
      return 'Rejected by the restaurant';
    case 'CANCELLED':
      if (paymentStatus === 'FAILED') return 'Payment failed';
      if (paymentStatus === 'REFUNDED') return 'Cancelled and refunded';
      if (paymentStatus === 'PAID') return 'Cancelled, refund pending';
      return 'Cancelled';
    case 'EXPIRED':
      return 'Not accepted in time';
  }
}

// Builds the answer field by field, so nothing else on the row can ever reach a customer.
export function toOrderView(row: CustomerOrderRow) {
  const items = [...row.items]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((item) => {
      const allergens = normaliseAllergens(item.allergens);
      return {
        name: item.name,
        unitPriceInPence: item.unitPriceInPence,
        quantity: item.quantity,
        lineTotalInPence: item.lineTotalInPence,
        allergens,
        allergenLabels: allergens.map((code) => allergenLabel(code) ?? code),
      };
    });

  return {
    reference: row.reference,
    restaurantName: row.restaurantName,
    status: row.status,
    statusLabel: customerStatusLabel(
      row.status,
      row.paymentStatus,
      row.fulfilment,
    ),
    paymentStatus: row.paymentStatus,
    fulfilment: row.fulfilment,
    contact: { name: row.customerName, phone: row.customerPhone },
    delivery:
      row.fulfilment === 'DELIVERY'
        ? {
            addressLine: row.deliveryAddressLine,
            city: row.deliveryCity,
            postcode: row.deliveryPostcode,
          }
        : null,
    note: row.note,
    totals: {
      subtotalInPence: row.subtotalInPence,
      deliveryFeeInPence: row.deliveryFeeInPence,
      serviceFeeInPence: row.serviceFeeInPence,
      totalInPence: row.totalInPence,
    },
    statusReason: row.statusReason,
    refundedInPartInPence: (row.payments ?? []).reduce(
      (sum, payment) => sum + payment.refundedInPence,
      0,
    ),
    placedAt: row.placedAt,
    estimatedReadyAt: row.estimatedReadyAt,
    completedAt: row.completedAt,
    // The customer saying the food arrived, or reporting a problem. Never anything about payouts.
    receivedConfirmedAt: row.customerConfirmedAt,
    problemReportedAt: row.problemReportedAt,
    createdAt: row.createdAt,
    items,
  };
}
