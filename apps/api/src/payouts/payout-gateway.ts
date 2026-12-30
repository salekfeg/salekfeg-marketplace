// What Salekfeg needs from a payment provider to pay a restaurant. Stripe is one implementation.
export const PAYOUT_GATEWAY = Symbol('PAYOUT_GATEWAY');

export interface TransferRequest {
  amountInPence: number;
  currency: string;
  destinationAccountId: string;
  orderReference: string;
  orderId: string;
  // The customer's payment this money comes from. The transfer waits for that payment's funds.
  paymentIntentId: string;
  // The same key always gives the same transfer, so a retry can never pay twice.
  idempotencyKey: string;
}

export type TransferResult =
  | { ok: true; transferId: string }
  // definitive: the provider refused, so nothing was sent and it is safe to try again with a new key.
  // not definitive: we do not know, so the SAME key must be used to ask again.
  | { ok: false; definitive: boolean; message: string };

export interface ReversalRequest {
  transferId: string;
  amountInPence: number;
  idempotencyKey: string;
}

export interface PayoutGateway {
  // Takes money back from the restaurant's balance. It can be refused if the balance is too low.
  reverseTransfer(request: ReversalRequest): Promise<TransferResult>;
  createTransfer(request: TransferRequest): Promise<TransferResult>;
}
