import { isSupportedCurrency } from '../payments/money.js';

// Every reason an order cannot be paid out yet. An administrator may press Approve only when this
// list is empty. The same function runs again on the server at the moment of approval, so nothing
// the browser shows can bypass it.
export type PayoutBlocker =
  | 'ORDER_NOT_COMPLETED'
  | 'NOT_PAID'
  | 'NOT_ELIGIBLE'
  | 'PROBLEM_OPEN'
  | 'DISPUTE_OPEN'
  | 'DISPUTE_LOST'
  | 'ACCOUNT_NOT_READY'
  | 'NOTHING_TO_PAY'
  | 'UNSUPPORTED_CURRENCY'
  | 'NO_PAYMENT_RECORD'
  | 'SELF_APPROVAL'
  | 'ALREADY_TRANSFERRED';

export interface PayoutCheckInput {
  status: string;
  paymentStatus: string;
  payoutStatus: string;
  problemReportedAt: Date | null;
  disputeStatus?: string | null;
  restaurantEarningsInPence: number;
  currency: string;
  hasSuccessfulPayment: boolean;
  restaurant: {
    ownerId: string;
    stripeConnectedAccountId: string | null;
    stripeAccountStatus: string;
  };
  approverId: string;
}

export const PAYOUT_BLOCKER_MESSAGES: Record<PayoutBlocker, string> = {
  ORDER_NOT_COMPLETED: 'The restaurant has not completed this order.',
  NOT_PAID: 'The customer’s payment is not confirmed as paid.',
  NOT_ELIGIBLE:
    'This order is not ready for payout yet. The customer must confirm, or 48 hours must pass.',
  PROBLEM_OPEN: 'A problem or dispute is open on this order. Resolve it first.',
  DISPUTE_OPEN:
    'The customer’s bank is still deciding a dispute on this order.',
  DISPUTE_LOST: 'The dispute was lost, so this order cannot be paid out.',
  ACCOUNT_NOT_READY:
    'The restaurant’s Stripe account cannot receive transfers yet.',
  NOTHING_TO_PAY: 'There is nothing to pay out on this order.',
  UNSUPPORTED_CURRENCY: 'This order’s currency is not supported for payouts.',
  NO_PAYMENT_RECORD: 'No successful payment is recorded for this order.',
  SELF_APPROVAL: 'You cannot approve a payout to your own restaurant.',
  ALREADY_TRANSFERRED: 'This order has already been paid out.',
};

// Payout states from which an approval may start (FAILED lets staff try again after a failure).
const STARTABLE = ['ELIGIBLE', 'FAILED', 'APPROVED'];

export function payoutBlockers(order: PayoutCheckInput): PayoutBlocker[] {
  if (order.payoutStatus === 'TRANSFERRED') return ['ALREADY_TRANSFERRED'];
  const blockers: PayoutBlocker[] = [];
  if (order.status !== 'COMPLETED') blockers.push('ORDER_NOT_COMPLETED');
  if (order.paymentStatus !== 'PAID') blockers.push('NOT_PAID');
  if (!order.hasSuccessfulPayment) blockers.push('NO_PAYMENT_RECORD');
  if (!STARTABLE.includes(order.payoutStatus)) blockers.push('NOT_ELIGIBLE');
  if (order.problemReportedAt) blockers.push('PROBLEM_OPEN');
  if (order.disputeStatus === 'OPEN') blockers.push('DISPUTE_OPEN');
  if (order.disputeStatus === 'LOST') blockers.push('DISPUTE_LOST');
  if (
    !order.restaurant.stripeConnectedAccountId ||
    order.restaurant.stripeAccountStatus !== 'ACTIVE'
  ) {
    blockers.push('ACCOUNT_NOT_READY');
  }
  if (
    !Number.isSafeInteger(order.restaurantEarningsInPence) ||
    order.restaurantEarningsInPence <= 0
  ) {
    blockers.push('NOTHING_TO_PAY');
  }
  if (!isSupportedCurrency(order.currency))
    blockers.push('UNSUPPORTED_CURRENCY');
  if (order.restaurant.ownerId === order.approverId)
    blockers.push('SELF_APPROVAL');
  return blockers;
}
