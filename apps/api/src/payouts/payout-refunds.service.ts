import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PAYOUT_GATEWAY, type PayoutGateway } from './payout-gateway.js';

// Who carries the cost of a refund made after the restaurant was paid. Staff choose each time.
export const REFUND_SOURCES = ['restaurant', 'platform'] as const;
export type RefundSource = (typeof REFUND_SOURCES)[number];

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

// A full refund for an order whose restaurant has already been paid.
//
// The order matters. When the money comes from the restaurant it is taken back FIRST, so a
// restaurant with too little balance stops everything before the customer is refunded. The payout
// is marked CANCELLED before Stripe is asked, so the reversal can never make it payable again.
@Injectable()
export class PayoutRefundsService {
  private readonly logger = new Logger('PayoutRefunds');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PAYOUT_GATEWAY) private readonly gateway: PayoutGateway | null,
    @Inject(PAYMENT_PROVIDER)
    private readonly payments: PaymentProvider | null,
  ) {}

  async refund(
    admin: AuthenticatedUser,
    reference: string,
    from: RefundSource,
    note: string,
    ipAddress?: string,
  ) {
    const { gateway, payments } = this;
    if (!gateway || !payments) {
      throw refusal(
        503,
        'REFUNDS_NOT_CONFIGURED',
        'Refunds are not available.',
      );
    }
    const order = await this.prisma.order.findUnique({
      where: { reference },
      select: {
        id: true,
        paymentStatus: true,
        payoutStatus: true,
        disputeStatus: true,
        restaurantEarningsInPence: true,
        refunds: { where: { status: 'PENDING' }, select: { id: true } },
        restaurant: { select: { ownerId: true } },
        payments: {
          where: {
            stripePaymentIntentId: { not: null },
            status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED'] },
          },
          select: {
            id: true,
            stripePaymentIntentId: true,
            amountInPence: true,
            refundedInPence: true,
          },
          take: 1,
        },
        transfers: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            stripeTransferId: true,
            status: true,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.restaurant.ownerId === admin.id) {
      throw refusal(
        409,
        'OWN_RESTAURANT',
        'You cannot refund an order from your own restaurant.',
      );
    }
    const payment = order.payments[0];
    const transfer = order.transfers[0];
    const paidOut =
      (order.payoutStatus === 'TRANSFERRED' ||
        order.payoutStatus === 'CANCELLED') &&
      (transfer?.status === 'SUCCEEDED' || transfer?.status === 'REVERSED');
    if (order.refunds.length > 0) {
      throw refusal(
        409,
        'REFUND_UNFINISHED',
        'Finish the earlier part refund first.',
      );
    }
    if (order.paymentStatus !== 'PAID' || !payment || !paidOut) {
      throw refusal(
        409,
        'NOT_REFUNDABLE',
        'Only a paid order whose restaurant has been paid can be refunded in full here.',
      );
    }
    if (order.disputeStatus === 'OPEN' || order.disputeStatus === 'LOST') {
      throw refusal(
        409,
        'DISPUTED',
        'This payment has a dispute. Handle it in the Stripe dashboard.',
      );
    }

    const log = (action: string, extra: Record<string, string> = {}) =>
      this.audit.record({
        actorId: admin.id,
        action,
        targetType: 'order',
        targetId: order.id,
        metadata: { reference, from, note, ...extra },
        ipAddress,
      });

    // CANCELLED with the transfer still SUCCEEDED means a reversal was asked for and not answered.
    const unanswered =
      order.payoutStatus === 'CANCELLED' && transfer.status === 'SUCCEEDED';
    if (unanswered && from === 'platform') {
      throw refusal(
        409,
        'REVERSAL_UNCONFIRMED',
        'Money may already have been taken from the restaurant. Choose the restaurant again to check.',
      );
    }

    if (from === 'restaurant' && transfer.status === 'SUCCEEDED') {
      await this.takeBack(
        gateway,
        order,
        transfer,
        reference,
        log,
        'payout.reversed_for_refund',
      );
    }

    const refunded = await payments.refund({
      paymentReference: payment.stripePaymentIntentId!,
      amountInPence: payment.amountInPence - payment.refundedInPence,
    });
    if (!refunded.ok) {
      await log('order.refund_failed');
      throw refusal(
        502,
        'REFUND_FAILED',
        'The customer has not been refunded. Press Refund again. Money already taken back is not taken twice.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: { id: payment.id },
        data: { status: 'REFUNDED', refundedInPence: payment.amountInPence },
      });
      await tx.order.updateMany({
        where: { id: order.id },
        data: { paymentStatus: 'REFUNDED' },
      });
    });
    await log('order.refunded_after_payout', {
      refundId: refunded.refundReference,
    });
    return { reference, refunded: true };
  }

  // Gives the customer part of the money back, before or after the restaurant has been paid.
  // When the restaurant pays, Salekfeg gives up its commission on the refunded food too.
  async refundPart(
    admin: AuthenticatedUser,
    reference: string,
    amountInPence: number,
    from: RefundSource,
    note: string,
    ipAddress?: string,
  ) {
    const { gateway, payments } = this;
    if (!gateway || !payments) {
      throw refusal(
        503,
        'REFUNDS_NOT_CONFIGURED',
        'Refunds are not available.',
      );
    }
    const order = await this.prisma.order.findUnique({
      where: { reference },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        payoutStatus: true,
        disputeStatus: true,
        subtotalInPence: true,
        commissionBasisPoints: true,
        restaurantEarningsInPence: true,
        restaurant: { select: { ownerId: true } },
        refunds: true,
        payments: {
          where: {
            stripePaymentIntentId: { not: null },
            status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED'] },
          },
          select: {
            id: true,
            stripePaymentIntentId: true,
            amountInPence: true,
            refundedInPence: true,
          },
          take: 1,
        },
        transfers: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { stripeTransferId: true, status: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.restaurant.ownerId === admin.id) {
      throw refusal(
        409,
        'OWN_RESTAURANT',
        'You cannot refund an order from your own restaurant.',
      );
    }
    const payment = order.payments[0];
    const paidOut = order.payoutStatus === 'TRANSFERRED';
    if (
      order.status !== 'COMPLETED' ||
      order.paymentStatus !== 'PAID' ||
      !payment ||
      !['NOT_ELIGIBLE', 'ELIGIBLE', 'FAILED', 'TRANSFERRED'].includes(
        order.payoutStatus,
      ) ||
      (paidOut && order.transfers[0]?.status !== 'SUCCEEDED')
    ) {
      throw refusal(
        409,
        'NOT_REFUNDABLE',
        'A part refund needs a completed, paid order that is not in the middle of a payout.',
      );
    }
    if (order.disputeStatus === 'OPEN' || order.disputeStatus === 'LOST') {
      throw refusal(
        409,
        'DISPUTED',
        'This payment has a dispute. Handle it in the Stripe dashboard.',
      );
    }

    let refund = order.refunds.find((r) => r.status === 'PENDING');
    if (
      refund &&
      (refund.amountInPence !== amountInPence || refund.paidBy !== from)
    ) {
      throw refusal(
        409,
        'REFUND_UNFINISHED',
        'Finish the earlier part refund first.',
      );
    }
    if (!refund) {
      if (amountInPence >= payment.amountInPence - payment.refundedInPence) {
        throw refusal(
          409,
          'AMOUNT_TOO_HIGH',
          'A part refund must be less than what is left of the payment.',
        );
      }
      let restaurantShare = 0;
      if (from === 'restaurant') {
        const foodAlreadyRefunded = order.refunds
          .filter((r) => r.status === 'DONE' && r.paidBy === 'restaurant')
          .reduce((sum, r) => sum + r.amountInPence, 0);
        const commission = Math.floor(
          (amountInPence * order.commissionBasisPoints + 5000) / 10_000,
        );
        restaurantShare = amountInPence - commission;
        if (
          amountInPence > order.subtotalInPence - foodAlreadyRefunded ||
          restaurantShare >= order.restaurantEarningsInPence
        ) {
          throw refusal(
            409,
            'AMOUNT_TOO_HIGH',
            'The restaurant can only be charged up to the price of the food.',
          );
        }
      }
      refund = await this.prisma.$transaction(async (tx) => {
        // Locks the order, so a payout approval cannot slip in between.
        const { count } = await tx.order.updateMany({
          where: {
            id: order.id,
            payoutStatus: order.payoutStatus,
            restaurantEarningsInPence: order.restaurantEarningsInPence,
          },
          data: { restaurantEarningsInPence: order.restaurantEarningsInPence },
        });
        if (count !== 1) {
          throw refusal(409, 'ORDER_CHANGED', 'The order changed. Try again.');
        }
        return tx.orderRefund.create({
          data: {
            orderId: order.id,
            amountInPence,
            refundedBeforeInPence: payment.refundedInPence,
            restaurantShareInPence: restaurantShare,
            paidBy: from,
            note,
            createdById: admin.id,
          },
        });
      });
    }

    const metadata = { reference, from, amountInPence, note: refund.note };
    if (paidOut && from === 'restaurant' && !refund.reversalId) {
      const reversed = await gateway.reverseTransfer({
        transferId: order.transfers[0]!.stripeTransferId!,
        amountInPence: refund.restaurantShareInPence,
        idempotencyKey: `reversal-partial-${refund.id}`,
      });
      if (!reversed.ok) {
        this.logger.error(`Reversal for ${reference}: ${reversed.message}`);
        if (!reversed.definitive) {
          throw refusal(
            503,
            'REVERSAL_UNCONFIRMED',
            'Stripe did not answer. Press Finish refund to check.',
          );
        }
        await this.prisma.orderRefund.update({
          where: { id: refund.id },
          data: { status: 'FAILED' },
        });
        throw refusal(
          409,
          'REVERSAL_REFUSED',
          `Stripe could not take the money back: ${reversed.message} The customer has not been refunded.`,
        );
      }
      await this.prisma.orderRefund.update({
        where: { id: refund.id },
        data: { reversalId: reversed.transferId },
      });
    }

    const total = refund.refundedBeforeInPence + refund.amountInPence;
    // Stripe's own report may already show it, for example after a lost answer.
    if (payment.refundedInPence < total) {
      const result = await payments.refund({
        paymentReference: payment.stripePaymentIntentId!,
        amountInPence: refund.amountInPence,
        idempotencyKey: `partial-refund-${refund.id}`,
      });
      if (!result.ok) {
        throw refusal(
          502,
          'REFUND_FAILED',
          'The customer has not been refunded yet. Press Finish refund to try again.',
        );
      }
    }

    const { id: refundId, restaurantShareInPence } = refund;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.orderRefund.updateMany({
        where: { id: refundId, status: 'PENDING' },
        data: { status: 'DONE' },
      });
      if (count !== 1) return; // already recorded
      await tx.payment.updateMany({
        where: { id: payment.id },
        data: { status: 'PARTIALLY_REFUNDED', refundedInPence: total },
      });
      if (from === 'restaurant') {
        await tx.order.updateMany({
          where: { id: order.id },
          data: {
            restaurantEarningsInPence: { decrement: restaurantShareInPence },
            commissionInPence: {
              decrement: amountInPence - restaurantShareInPence,
            },
          },
        });
      }
      await this.audit.record(
        {
          actorId: admin.id,
          action: 'order.part_refunded',
          targetType: 'order',
          targetId: order.id,
          metadata,
          ipAddress,
        },
        tx,
      );
    });
    return { reference, refunded: true };
  }

  // The bank took the money back from Salekfeg after the restaurant had been paid. The customer
  // already has it, so nothing is refunded here: staff only decide who bears the loss.
  async settleLostDispute(
    admin: AuthenticatedUser,
    reference: string,
    from: RefundSource,
    note: string,
    ipAddress?: string,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { reference },
      select: {
        id: true,
        payoutStatus: true,
        disputeStatus: true,
        disputeLossPaidBy: true,
        restaurantEarningsInPence: true,
        restaurant: { select: { ownerId: true } },
        transfers: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, stripeTransferId: true, status: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.restaurant.ownerId === admin.id) {
      throw refusal(
        409,
        'OWN_RESTAURANT',
        'You cannot decide this for your own restaurant.',
      );
    }
    const transfer = order.transfers[0];
    if (
      order.disputeStatus !== 'LOST' ||
      order.disputeLossPaidBy !== null ||
      !['TRANSFERRED', 'CANCELLED'].includes(order.payoutStatus) ||
      (transfer?.status !== 'SUCCEEDED' && transfer?.status !== 'REVERSED')
    ) {
      throw refusal(
        409,
        'NOTHING_TO_SETTLE',
        'There is no lost dispute to settle on this order.',
      );
    }
    // Once money has left the restaurant, or may have, "Salekfeg pays" would be untrue.
    if (from === 'platform' && order.payoutStatus !== 'TRANSFERRED') {
      throw refusal(
        409,
        'REVERSAL_UNCONFIRMED',
        'Money has been, or may have been, taken from the restaurant. Choose the restaurant.',
      );
    }
    const log = (action: string, extra: Record<string, string> = {}) =>
      this.audit.record({
        actorId: admin.id,
        action,
        targetType: 'order',
        targetId: order.id,
        metadata: { reference, from, note, ...extra },
        ipAddress,
      });

    if (from === 'restaurant' && transfer.status === 'SUCCEEDED') {
      if (!this.gateway) {
        throw refusal(503, 'PAYOUTS_NOT_CONFIGURED', 'Stripe is not set up.');
      }
      await this.takeBack(
        this.gateway,
        order,
        transfer,
        reference,
        log,
        'payout.reversed_for_dispute',
      );
    }

    const { count } = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        disputeLossPaidBy: null,
        // So "Salekfeg pays" cannot be recorded while a reversal is under way.
        ...(from === 'platform'
          ? { payoutStatus: 'TRANSFERRED' as const }
          : {}),
      },
      data: { disputeLossPaidBy: from },
    });
    if (count !== 1) {
      throw refusal(
        409,
        'ORDER_CHANGED',
        'The order changed. Reload the page.',
      );
    }
    await log('order.dispute_loss_settled');
    return { reference, settled: true };
  }

  // Takes the restaurant's earnings back. The payout is marked CANCELLED before Stripe is asked.
  private async takeBack(
    gateway: PayoutGateway,
    order: { id: string; restaurantEarningsInPence: number },
    transfer: { id: string; stripeTransferId: string | null },
    reference: string,
    log: (action: string, extra?: Record<string, string>) => Promise<unknown>,
    doneAction: string,
  ): Promise<void> {
    await this.prisma.order.updateMany({
      where: { id: order.id, payoutStatus: 'TRANSFERRED' },
      data: { payoutStatus: 'CANCELLED' },
    });
    // Stripe remembers a refusal against its key, so each new try after one needs a new key.
    const refused = await this.prisma.auditLog.count({
      where: { action: 'payout.reversal_refused', targetId: order.id },
    });
    const result = await gateway.reverseTransfer({
      transferId: transfer.stripeTransferId!,
      // What the restaurant still holds, after any part refunds.
      amountInPence: order.restaurantEarningsInPence,
      idempotencyKey: `reversal-${transfer.id}-${refused + 1}`,
    });
    if (!result.ok) {
      this.logger.error(`Reversal for ${reference}: ${result.message}`);
      if (!result.definitive) {
        throw refusal(
          503,
          'REVERSAL_UNCONFIRMED',
          'Stripe did not answer. Nothing else has changed. Try again to check.',
        );
      }
      await this.prisma.order.updateMany({
        where: { id: order.id, payoutStatus: 'CANCELLED' },
        data: { payoutStatus: 'TRANSFERRED' },
      });
      await log('payout.reversal_refused');
      throw refusal(
        409,
        'REVERSAL_REFUSED',
        `Stripe could not take the money back: ${result.message} Nothing else has changed.`,
      );
    }
    await this.prisma.transfer.updateMany({
      where: { id: transfer.id },
      data: { status: 'REVERSED' },
    });
    await log(doneAction, { reversalId: result.transferId });
  }
}
