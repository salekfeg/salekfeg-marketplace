import { Inject, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
} from '../generated/prisma/client.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { orderDeadlines } from './order-builder.js';
import {
  OrderLifecycleService,
  movableOrderSelect,
} from './order-lifecycle.service.js';

export type PaymentOutcome =
  | 'placed' // the order is now paid and placed
  | 'already' // this exact payment was already recorded
  | 'refunded' // a payment we could not use was given back
  | 'mismatch' // the amount or currency was not what the order costs: nothing is placed
  | 'unknown_order'
  | 'refund_failed';

interface PaidPayment {
  orderId: string;
  paymentIntentId: string;
  amountReceivedInPence: number;
  currency: string;
  paymentMethod?: string | null;
}

// What happens to an order when the payment provider tells us, by a VERIFIED webhook, how the
// payment went. This is the only code that can place an order paid for on a hosted checkout.
@Injectable()
export class OrderPaymentsService {
  private readonly logger = new Logger('OrderPayments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lifecycle: OrderLifecycleService,
    @Inject(PAYMENT_PROVIDER)
    private readonly payments: PaymentProvider | null,
  ) {}

  // A dispute can arrive BEFORE the payment has been saved here, so when no record matches,
  // Stripe is asked which order it was. Failing loudly makes Stripe send the event again.
  private async orderIdFor(paymentIntentId: string): Promise<string | null> {
    const saved = await this.prisma.payment.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
      select: { orderId: true },
    });
    if (saved) return saved.orderId;
    const found = await this.payments?.inspectPayment?.(paymentIntentId);
    if (found === null) {
      throw new Error(`Could not look up disputed payment ${paymentIntentId}`);
    }
    return found?.orderId ?? null;
  }

  async confirmPaid(payment: PaidPayment): Promise<PaymentOutcome> {
    const order = await this.prisma.order.findUnique({
      where: { id: payment.orderId },
      select: {
        ...movableOrderSelect,
        currency: true,
        paymentProvider: true,
        restaurant: { select: { prepTimeMinutes: true } },
      },
    });
    if (!order) return 'unknown_order';

    // The money must match what the server worked out. A mismatch places nothing.
    if (
      payment.amountReceivedInPence !== order.totalInPence ||
      payment.currency.toUpperCase() !== order.currency
    ) {
      this.logger.error(
        `Payment ${payment.paymentIntentId} does not match order ${order.reference}`,
      );
      return 'mismatch';
    }

    if (order.status === OrderStatus.PENDING_PAYMENT) {
      const placedAt = new Date();
      const placed = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.order.updateMany({
          where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
          data: {
            status: OrderStatus.PLACED,
            paymentStatus: PaymentStatus.PAID,
            paymentProvider: 'stripe',
            paymentReference: payment.paymentIntentId,
            placedAt,
            ...orderDeadlines(placedAt, order.restaurant.prepTimeMinutes),
          },
        });
        if (count !== 1) return false;
        await this.recordSuccess(tx, order.id, payment);
        await this.audit.record(
          {
            actorId: null,
            action: 'order.placed',
            targetType: 'order',
            targetId: order.id,
            metadata: {
              reference: order.reference,
              totalInPence: order.totalInPence,
            },
          },
          tx,
        );
        return true;
      });
      if (placed) return 'placed';
      // Someone else changed it first. Look again at where it stands now.
      return this.confirmPaid(payment);
    }

    if (order.paymentReference === payment.paymentIntentId) return 'already';

    // The order is not waiting for payment (cancelled, expired) or is already paid by a different
    // payment. This payment cannot be used, so it is given back.
    await this.recordSuccess(this.prisma, order.id, payment);
    const alreadyPaid = order.paymentStatus === PaymentStatus.PAID;
    let refunded: boolean;
    if (alreadyPaid) {
      refunded = await this.lifecycle.refundPaymentIntent(
        payment.paymentIntentId,
        payment.amountReceivedInPence,
      );
    } else {
      await this.prisma.order.updateMany({
        where: { id: order.id, paymentStatus: { not: PaymentStatus.PAID } },
        data: {
          paymentStatus: PaymentStatus.PAID,
          paymentProvider: 'stripe',
          paymentReference: payment.paymentIntentId,
        },
      });
      await this.lifecycle.refund({
        ...order,
        paymentStatus: PaymentStatus.PAID,
        paymentReference: payment.paymentIntentId,
      });
      const after = await this.prisma.order.findUnique({
        where: { id: order.id },
        select: { paymentStatus: true },
      });
      refunded = after?.paymentStatus === PaymentStatus.REFUNDED;
    }
    await this.audit.record({
      actorId: null,
      action: 'order.late_payment',
      targetType: 'order',
      targetId: order.id,
      metadata: { reference: order.reference, refunded },
    });
    return refunded ? 'refunded' : 'refund_failed';
  }

  // The customer's payment failed or the checkout was abandoned. Only an order that is still
  // waiting for payment is touched.
  async cancelUnpaid(orderId: string, reason: string): Promise<void> {
    const { count } = await this.prisma.order.updateMany({
      where: { id: orderId, status: OrderStatus.PENDING_PAYMENT },
      data: {
        status: OrderStatus.CANCELLED,
        paymentStatus: PaymentStatus.FAILED,
        statusReason: reason,
      },
    });
    if (count === 1) {
      await this.prisma.payment.updateMany({
        where: { orderId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      await this.audit.record({
        actorId: null,
        action: 'order.payment_abandoned',
        targetType: 'order',
        targetId: orderId,
        metadata: { reason },
      });
    }
  }

  async paymentFailed(orderId: string): Promise<void> {
    // The customer can try another card on the same checkout, so the order stays open.
    await this.prisma.payment.updateMany({
      where: { orderId, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
  }

  // A refund made on the provider's side (for example from the Stripe dashboard).
  async reconcileRefund(
    paymentIntentId: string,
    amountRefundedInPence: number,
  ): Promise<void> {
    const payment = await this.prisma.payment.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
      select: { id: true, orderId: true, amountInPence: true },
    });
    if (!payment) return;
    const full = amountRefundedInPence >= payment.amountInPence;
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        refundedInPence: Math.min(amountRefundedInPence, payment.amountInPence),
        status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      },
    });
    if (full) {
      await this.prisma.order.updateMany({
        where: { id: payment.orderId, paymentStatus: PaymentStatus.PAID },
        data: { paymentStatus: PaymentStatus.REFUNDED },
      });
    }
  }

  // A customer opened a dispute. No payout or refund can happen until the bank decides.
  async recordDispute(
    paymentIntentId: string,
    disputeId: string,
  ): Promise<void> {
    this.logger.error(
      `DISPUTE ${disputeId} opened on payment ${paymentIntentId}`,
    );
    const orderId = await this.orderIdFor(paymentIntentId);
    if (!orderId) return;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { disputeId: true, disputeStatus: true },
    });
    // Events can arrive late. A dispute that is already decided stays decided.
    if (order?.disputeId === disputeId && order.disputeStatus !== 'OPEN')
      return;
    await this.prisma.order.updateMany({
      where: { id: orderId },
      data: { disputeStatus: 'OPEN', disputeId },
    });
    await this.prisma.order.updateMany({
      where: {
        id: orderId,
        payoutStatus: {
          in: [PayoutStatus.ELIGIBLE, PayoutStatus.FAILED],
        },
      },
      data: { payoutStatus: PayoutStatus.NOT_ELIGIBLE },
    });
    await this.audit.record({
      actorId: null,
      action: 'payment.dispute_opened',
      targetType: 'order',
      targetId: orderId,
      metadata: { disputeId },
    });
  }

  // The bank has decided. Won releases the payout, lost cancels it.
  async closeDispute(
    paymentIntentId: string,
    disputeId: string,
    won: boolean,
  ): Promise<boolean> {
    const id = await this.orderIdFor(paymentIntentId);
    if (!id) return false;
    await this.prisma.order.updateMany({
      where: { id },
      data: { disputeStatus: won ? 'WON' : 'LOST', disputeId },
    });
    if (won) {
      // A problem the customer reported themselves is separate and stays.
      await this.prisma.order.updateMany({
        where: {
          id,
          status: 'COMPLETED',
          paymentStatus: 'PAID',
          payoutStatus: PayoutStatus.NOT_ELIGIBLE,
          customerConfirmedAt: { not: null },
          problemReportedAt: null,
        },
        data: { payoutStatus: PayoutStatus.ELIGIBLE },
      });
    } else {
      const order = await this.prisma.order.findUnique({
        where: { id },
        select: { payoutStatus: true },
      });
      if (order?.payoutStatus === PayoutStatus.TRANSFERRED) {
        this.logger.error(
          `Dispute ${disputeId} was lost AFTER the restaurant was paid. Check order ${id}.`,
        );
      }
      await this.prisma.order.updateMany({
        where: {
          id,
          payoutStatus: {
            in: [
              PayoutStatus.NOT_ELIGIBLE,
              PayoutStatus.ELIGIBLE,
              PayoutStatus.FAILED,
            ],
          },
        },
        data: { payoutStatus: PayoutStatus.CANCELLED },
      });
    }
    await this.audit.record({
      actorId: null,
      action: won ? 'payment.dispute_won' : 'payment.dispute_lost',
      targetType: 'order',
      targetId: id,
      metadata: { disputeId },
    });
    return true;
  }

  private async recordSuccess(
    db: Pick<PrismaService, 'payment'>,
    orderId: string,
    payment: PaidPayment,
  ) {
    const paidAt = new Date();
    const { count } = await db.payment.updateMany({
      where: { orderId, status: { in: ['PENDING', 'FAILED'] } },
      data: {
        status: 'SUCCEEDED',
        stripePaymentIntentId: payment.paymentIntentId,
        paymentMethod: payment.paymentMethod ?? null,
        paidAt,
      },
    });
    if (count === 0) {
      const known = await db.payment.findUnique({
        where: { stripePaymentIntentId: payment.paymentIntentId },
        select: { id: true },
      });
      if (!known) {
        await db.payment.create({
          data: {
            orderId,
            stripePaymentIntentId: payment.paymentIntentId,
            amountInPence: payment.amountReceivedInPence,
            currency: payment.currency.toUpperCase(),
            status: 'SUCCEEDED',
            paymentMethod: payment.paymentMethod ?? null,
            paidAt,
          },
        });
      }
    }
  }
}
