import Stripe from 'stripe';
import type {
  ChargeRequest,
  ChargeResult,
  CheckoutLookup,
  PaymentInspection,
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
                  name: `Salekfeg ${request.booking ? 'chef booking' : 'order'} ${request.orderReference}`,
                },
              },
            },
          ],
          // The webhook finds the order again from this, never from anything the browser sends.
          metadata: {
            [request.booking ? 'bookingId' : 'orderId']: request.orderId,
            orderReference: request.orderReference,
          },
          payment_intent_data: {
            metadata: {
              [request.booking ? 'bookingId' : 'orderId']: request.orderId,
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

  // Reads a checkout again. Creating it a second time would fail: Stripe refuses a repeated key
  // when any detail differs, and the expiry time is different on every attempt.
  async findCheckout(sessionId: string): Promise<CheckoutLookup> {
    try {
      const session = await this.stripe.checkout.sessions.retrieve(sessionId);
      if (session.status === 'complete') {
        const intent = session.payment_intent;
        if (session.payment_status !== 'paid' || typeof intent !== 'string') {
          return { state: 'paid' };
        }
        return {
          state: 'paid',
          payment: {
            intentId: intent,
            amountInPence: session.amount_total ?? 0,
            currency: session.currency ?? '',
          },
        };
      }
      if (session.status === 'open' && session.url) {
        return { state: 'open', url: session.url };
      }
      return { state: 'expired' };
    } catch (error) {
      return {
        state: 'unavailable',
        message:
          error instanceof Error ? error.message : 'Stripe is unavailable.',
      };
    }
  }

  async inspectPayment(
    paymentIntentId: string,
  ): Promise<PaymentInspection | null> {
    try {
      const intent = await this.stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ['latest_charge'] },
      );
      const charge = intent.latest_charge;
      return {
        orderId: intent.metadata?.orderId ?? null,
        disputed:
          typeof charge === 'object' && charge !== null && charge.disputed,
      };
    } catch {
      return null;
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
          idempotencyKey:
            request.idempotencyKey ??
            `refund-${request.paymentReference}-${request.amountInPence}`,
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
