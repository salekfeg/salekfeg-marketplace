import Stripe from 'stripe';
import type {
  ReversalRequest,
  PayoutGateway,
  TransferRequest,
  TransferResult,
} from '../../payouts/payout-gateway.js';

// Sends a restaurant its earnings from SALEKFELG's Stripe balance. A Stripe transfer moves money to
// the restaurant's Stripe balance. The restaurant's bank then receives it on the restaurant's own
// payout schedule, which can be a few days later. The transfer is not a bank payment.
export class StripePayoutGateway implements PayoutGateway {
  private readonly stripe: Stripe;

  constructor(secretKey: string, client?: Stripe) {
    this.stripe = client ?? new Stripe(secretKey);
  }

  async createTransfer(request: TransferRequest): Promise<TransferResult> {
    try {
      // The charge behind the payment. Linking the transfer to it means Stripe sends the money as
      // soon as that payment's funds are available, instead of failing on a low balance.
      const intent = await this.stripe.paymentIntents.retrieve(
        request.paymentIntentId,
      );
      const charge =
        typeof intent.latest_charge === 'string'
          ? intent.latest_charge
          : intent.latest_charge?.id;
      if (!charge) {
        return {
          ok: false,
          definitive: true,
          message: 'The payment has no charge to pay out from.',
        };
      }

      const transfer = await this.stripe.transfers.create(
        {
          amount: request.amountInPence,
          currency: request.currency.toLowerCase(),
          destination: request.destinationAccountId,
          source_transaction: charge,
          transfer_group: request.orderReference,
          metadata: {
            orderId: request.orderId,
            orderReference: request.orderReference,
          },
        },
        { idempotencyKey: request.idempotencyKey },
      );
      return { ok: true, transferId: transfer.id };
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // A 4xx answer means Stripe refused and nothing moved. Anything else (a timeout, a 5xx, a
      // rate limit, a clash of keys) leaves us not knowing, so the same key is used to ask again.
      const refused =
        status !== undefined &&
        status >= 400 &&
        status < 500 &&
        status !== 409 &&
        status !== 429;
      return {
        ok: false,
        definitive: refused,
        message:
          error instanceof Error ? error.message : 'The transfer failed.',
      };
    }
  }

  async reverseTransfer(request: ReversalRequest): Promise<TransferResult> {
    try {
      const reversal = await this.stripe.transfers.createReversal(
        request.transferId,
        { amount: request.amountInPence },
        { idempotencyKey: request.idempotencyKey },
      );
      // transferId here is the id of the reversal.
      return { ok: true, transferId: reversal.id };
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      return {
        ok: false,
        definitive:
          status !== undefined &&
          status >= 400 &&
          status < 500 &&
          status !== 409 &&
          status !== 429,
        message:
          error instanceof Error ? error.message : 'The reversal failed.',
      };
    }
  }
}
