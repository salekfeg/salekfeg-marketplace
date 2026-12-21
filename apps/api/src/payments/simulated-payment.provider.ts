import { randomBytes } from 'node:crypto';
import type {
  ChargeRequest,
  ChargeResult,
  PaymentProvider,
  RefundRequest,
  RefundResult,
} from './payment-provider.js';

// A pretend payment provider, for development and tests. It never touches real money.
// The "card" is a test word. It remembers payments in memory only, so a restart forgets them.
export const SIMULATED_SUCCESS_TOKEN = 'sim_success';
export const SIMULATED_DECLINE_TOKEN = 'sim_declined';
export const SIMULATED_OUTAGE_TOKEN = 'sim_unavailable';

interface StoredCharge {
  amountInPence: number;
  refundReference: string | null;
}

const isMoney = (value: number) => Number.isSafeInteger(value) && value >= 1;
const reference = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`;

export class SimulatedPaymentProvider implements PaymentProvider {
  readonly name = 'simulated';
  readonly mode = 'token' as const;
  readonly requiresPayoutReadyRestaurant = false;
  private readonly charges = new Map<string, StoredCharge>();
  private readonly byOrder = new Map<string, string>();

  async charge(request: ChargeRequest): Promise<ChargeResult> {
    if (!isMoney(request.amountInPence)) {
      return { ok: false, reason: 'INVALID_AMOUNT', message: 'The payment amount is not valid.' };
    }
    if (request.paymentToken === SIMULATED_DECLINE_TOKEN) {
      return { ok: false, reason: 'DECLINED', message: 'Your payment was declined.' };
    }
    if (request.paymentToken === SIMULATED_OUTAGE_TOKEN) {
      return {
        ok: false,
        reason: 'UNAVAILABLE',
        message: 'Payments are not available right now. Please try again later.',
      };
    }
    // Anything else is not a token we know. It is never repeated back.
    if (request.paymentToken !== SIMULATED_SUCCESS_TOKEN) {
      return {
        ok: false,
        reason: 'INVALID_TOKEN',
        message: 'The payment details were not valid. Please try again.',
      };
    }

    // The same order is never charged twice. The same order with a different amount is a mistake.
    const existing = this.byOrder.get(request.orderReference);
    if (existing !== undefined) {
      const charge = this.charges.get(existing);
      if (charge && charge.amountInPence === request.amountInPence) {
        return { ok: true, paymentReference: existing };
      }
      return {
        ok: false,
        reason: 'IDEMPOTENCY_CONFLICT',
        message: 'This order was already paid with a different amount.',
      };
    }

    const paymentReference = reference('sim_pay');
    this.charges.set(paymentReference, {
      amountInPence: request.amountInPence,
      refundReference: null,
    });
    this.byOrder.set(request.orderReference, paymentReference);
    return { ok: true, paymentReference };
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    if (!isMoney(request.amountInPence)) {
      return { ok: false, reason: 'INVALID_AMOUNT', message: 'The refund amount is not valid.' };
    }
    const charge = this.charges.get(request.paymentReference);
    if (!charge) {
      return { ok: false, reason: 'NOT_FOUND', message: 'We could not find that payment.' };
    }
    if (charge.amountInPence !== request.amountInPence) {
      return {
        ok: false,
        reason: 'AMOUNT_MISMATCH',
        message: 'Only the full amount can be refunded.',
      };
    }
    // Refunding twice gives the same answer and refunds once.
    if (charge.refundReference === null) {
      charge.refundReference = reference('sim_ref');
    }
    return { ok: true, refundReference: charge.refundReference };
  }
}