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
        restaurant: { select: { ownerId: true } },
        payments: {
          where: { stripePaymentIntentId: { not: null }, status: 'SUCCEEDED' },
          select: {
            id: true,
            stripePaymentIntentId: true,
            amountInPence: true,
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
            amountInPence: true,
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
    if (order.paymentStatus !== 'PAID' || !payment || !paidOut) {
      throw refusal(
        409,
        'NOT_REFUNDABLE',
        'Only a paid order whose restaurant has been paid, with no earlier part refund, can be refunded here.',
      );
    }
    const disputes = await this.prisma.auditLog.count({
      where: { action: 'payment.dispute_opened', targetId: order.id },
    });
    if (disputes > 0) {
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
        amountInPence: transfer.amountInPence,
        idempotencyKey: `reversal-${transfer.id}-${refused + 1}`,
      });
      if (!result.ok) {
        this.logger.error(`Reversal for ${reference}: ${result.message}`);
        if (!result.definitive) {
          throw refusal(
            503,
            'REVERSAL_UNCONFIRMED',
            'Stripe did not answer. The customer has not been refunded. Try again to check.',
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
          `Stripe could not take the money back: ${result.message} The customer has not been refunded.`,
        );
      }
      await this.prisma.transfer.updateMany({
        where: { id: transfer.id },
        data: { status: 'REVERSED' },
      });
      await log('payout.reversed_for_refund', {
        reversalId: result.transferId,
      });
    }

    const refunded = await payments.refund({
      paymentReference: payment.stripePaymentIntentId!,
      amountInPence: payment.amountInPence,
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
}
