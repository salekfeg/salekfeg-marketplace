import Stripe from 'stripe';
import type {
  ChargeRequest,
  ChargeResult,
  CheckoutRequest,
  CheckoutResult,
  PaymentProvider,
  RefundRequest,
  RefundResult,
} from '../payment-provider.js';

const CHECKOUT_MINUTES = 30; // the shortest time Stripe allows

// Customer payments through Stripe Checkout.
//
// Every charge is created on SALEKFEG's own Stripe account. Restaurants never take the customer's
// payment: they are paid later by a separate transfer. So there is no connected-account option, no
// on-behalf-of account and no transfer data anywhere in this file.
export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'stripe';
  readonly mode = 'redirect' as const;
  readonly requiresPayoutReadyRestaurant = true;
  private readonly stripe: Stripe;

  // A test can pass its own Stripe client. Real use passes only the key.
  constructor(secretKey: string, client?: Stripe) {
    this.stripe = client ?? new Stripe(secretKey);
  }

  async createCheckout(request: CheckoutRequest): Promise<CheckoutResult> {
    try {
      const session = await this.stripe.checkout.sessions.create(
        {
          mode: 'payment',
          client_reference_id: request.orderId,
          customer_email: request.customerEmail || undefined,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: request.currency.toLowerCase(),
                unit_amount: request.amountInPence,
                product_data: {
                  name: `Salekfeg order ${request.orderReference}`,
                },
              },
            },
          ],
          // The webhook finds the order again from this, never from anything the browser sends.
          metadata: {
            orderId: request.orderId,
            orderReference: request.orderReference,
          },
          payment_intent_data: {
            metadata: {
              orderId: request.orderId,
              orderReference: request.orderReference,
            },
          },
          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
          expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
        },
        { idempotencyKey: request.idempotencyKey },
      );
      if (!session.url) throw new Error('Stripe returned no checkout address.');
      return { ok: true, sessionId: session.id, url: session.url };
    } catch (error) {
      return {
        ok: false,
        reason: 'UNAVAILABLE',
        message:
          error instanceof Error ? error.message : 'Stripe is unavailable.',
      };
    }
  }

  // Not used: a Stripe payment is confirmed by webhook, never by a token sent from the browser.
  charge(_request: ChargeRequest): Promise<ChargeResult> {
    return Promise.resolve({
      ok: false,
      reason: 'UNAVAILABLE',
      message: 'Stripe payments are made on the checkout page.',
    });
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    try {
      const refund = await this.stripe.refunds.create(
        {
          payment_intent: request.paymentReference,
          amount: request.amountInPence,
        },
        // The same refund asked for twice is made once.
        {
          idempotencyKey: `refund-${request.paymentReference}-${request.amountInPence}`,
        },
      );
      return { ok: true, refundReference: refund.id };
    } catch (error) {
      const code = (error as { code?: string }).code;
      return {
        ok: false,
        reason: code === 'resource_missing' ? 'NOT_FOUND' : 'UNAVAILABLE',
        message: error instanceof Error ? error.message : 'The refund failed.',
      };
    }
  }
}
