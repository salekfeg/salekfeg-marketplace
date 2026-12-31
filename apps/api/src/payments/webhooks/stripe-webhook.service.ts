import { BookingPaymentsService } from '../booking-payments.js';
import { ChefPaymentsService } from '../chef-payments.js';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { WebhookProcessingStatus } from '../../generated/prisma/client.js';
import { OrderPaymentsService } from '../../orders/order-payments.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PayoutReconciliationService } from '../../payouts/payout-reconciliation.service.js';
import { RestaurantPaymentsService } from '../restaurant-payments.service.js';

export type WebhookSource = 'platform' | 'connect';

const fail = (status: number, error: string, message: string) =>
  new HttpException({ error, message }, status);

const isDuplicate = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'P2002';

// Verifies, records and handles Stripe webhooks. Nothing here trusts a request until its signature
// has been checked against the exact bytes Stripe sent.
@Injectable()
export class StripeWebhookService {
  private readonly logger = new Logger('StripeWebhooks');
  // Only used to check signatures. It makes no calls to Stripe.
  private readonly verifier = new Stripe('sk_signature_check_only');

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderPayments: OrderPaymentsService,
    private readonly restaurantPayments: RestaurantPaymentsService,
    private readonly chefPayments: ChefPaymentsService,
    private readonly bookingPayments: BookingPaymentsService,
    private readonly payouts: PayoutReconciliationService,
  ) {}

  async receive(
    raw: Buffer | undefined,
    signature: string | undefined,
    source: WebhookSource,
  ) {
    const secret = (
      source === 'platform'
        ? process.env.STRIPE_WEBHOOK_SECRET
        : process.env.STRIPE_CONNECT_WEBHOOK_SECRET
    )?.trim();
    // No secret means no way to tell a real event from a forged one, so nothing is accepted.
    if (!secret)
      throw fail(503, 'WEBHOOKS_NOT_CONFIGURED', 'Webhooks are not set up.');
    if (!raw || !signature)
      throw fail(400, 'INVALID_SIGNATURE', 'Invalid signature.');

    let event: Stripe.Event;
    try {
      event = this.verifier.webhooks.constructEvent(raw, signature, secret);
    } catch {
      throw fail(400, 'INVALID_SIGNATURE', 'Invalid signature.');
    }

    // One row per Stripe event id. An event already finished is acknowledged and not repeated.
    try {
      await this.prisma.paymentWebhook.create({
        data: { stripeEventId: event.id, eventType: event.type, source },
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      const existing = await this.prisma.paymentWebhook.findUnique({
        where: { stripeEventId: event.id },
        select: { processingStatus: true },
      });
      if (
        existing?.processingStatus === WebhookProcessingStatus.PROCESSED ||
        existing?.processingStatus === WebhookProcessingStatus.IGNORED
      ) {
        return { received: true, duplicate: true };
      }
      // Received before but not finished (it failed or the server stopped): try again.
    }

    try {
      const handled = await this.handle(event);
      await this.prisma.paymentWebhook.update({
        where: { stripeEventId: event.id },
        data: {
          processingStatus: handled
            ? WebhookProcessingStatus.PROCESSED
            : WebhookProcessingStatus.IGNORED,
          processedAt: new Date(),
          errorMessage: null,
        },
      });
      return { received: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Webhook ${event.id} (${event.type}) failed: ${message}`,
      );
      await this.prisma.paymentWebhook
        .update({
          where: { stripeEventId: event.id },
          data: {
            processingStatus: WebhookProcessingStatus.FAILED,
            errorMessage: message.slice(0, 500),
          },
        })
        .catch(() => undefined);
      // A failure answer makes Stripe send the event again later.
      throw fail(500, 'WEBHOOK_FAILED', 'The event could not be processed.');
    }
  }

  // Returns true when the event was acted on, false when it is one we only record.
  private async handle(event: Stripe.Event): Promise<boolean> {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const intent = event.data.object;
        if (intent.metadata?.bookingId) {
          return this.bookingPayments.confirm(
            intent.metadata.bookingId,
            intent.id,
            intent.amount_received,
            intent.currency,
          );
        }
        const orderId = intent.metadata?.orderId;
        if (!orderId) return false; // not one of our checkouts
        const outcome = await this.orderPayments.confirmPaid({
          orderId,
          paymentIntentId: intent.id,
          amountReceivedInPence: intent.amount_received,
          currency: intent.currency,
          paymentMethod:
            typeof intent.payment_method === 'string'
              ? intent.payment_method
              : null,
        });
        // A payment that does not match its order is an alarm, and the event is retried and logged.
        if (
          outcome === 'mismatch' ||
          outcome === 'refund_failed' ||
          outcome === 'unknown_order'
        ) {
          throw new Error(`Payment ${intent.id} needs attention: ${outcome}`);
        }
        return true;
      }
      case 'payment_intent.payment_failed': {
        const orderId = event.data.object.metadata?.orderId;
        if (!orderId) return false;
        await this.orderPayments.paymentFailed(orderId);
        return true;
      }
      case 'payment_intent.canceled':
      case 'checkout.session.expired': {
        const object = event.data.object as {
          metadata?: Stripe.Metadata | null;
        };
        const orderId = object.metadata?.orderId;
        if (!orderId) return false;
        await this.orderPayments.cancelUnpaid(
          orderId,
          'Payment was not completed.',
        );
        return true;
      }
      case 'charge.refunded': {
        const charge = event.data.object;
        const intent =
          typeof charge.payment_intent === 'string'
            ? charge.payment_intent
            : null;
        if (!intent) return false;
        await this.orderPayments.reconcileRefund(
          intent,
          charge.amount_refunded,
        );
        return true;
      }
      case 'charge.dispute.created': {
        const dispute = event.data.object;
        const intent =
          typeof dispute.payment_intent === 'string'
            ? dispute.payment_intent
            : null;
        if (!intent) return false;
        await this.orderPayments.recordDispute(intent, dispute.id);
        return true;
      }
      case 'charge.dispute.closed': {
        const dispute = event.data.object;
        const intent =
          typeof dispute.payment_intent === 'string'
            ? dispute.payment_intent
            : null;
        if (!intent) return false;
        // warning_closed is an early warning that never became a real dispute.
        return this.orderPayments.closeDispute(
          intent,
          dispute.id,
          dispute.status !== 'lost',
        );
      }
      case 'account.updated': {
        return (
          (await this.restaurantPayments.syncAccount(event.data.object.id)) ||
          (await this.chefPayments.syncAccount(event.data.object.id))
        );
      }
      case 'transfer.created': {
        const transfer = event.data.object;
        return this.payouts.transferCreated(
          transfer.id,
          transfer.metadata?.orderId,
        );
      }
      case 'transfer.reversed': {
        return this.payouts.transferReversed(
          event.data.object.id,
          event.data.object.reversed,
        );
      }
      case 'payout.failed': {
        return this.payouts.bankPayoutFailed(event.account);
      }
      default:
        // Anything else is recorded for the audit trail and not acted on.
        return false;
    }
  }
}
