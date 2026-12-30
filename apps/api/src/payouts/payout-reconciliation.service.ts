import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Keeps our records in step with what Stripe says happened to a transfer, from VERIFIED webhooks.
@Injectable()
export class PayoutReconciliationService {
  private readonly logger = new Logger('PayoutReconciliation');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Stripe made a transfer. If we asked for it but never heard back, this finishes the job.
  async transferCreated(
    transferId: string,
    orderId: string | undefined,
  ): Promise<boolean> {
    const known = await this.prisma.transfer.findUnique({
      where: { stripeTransferId: transferId },
      select: { id: true, orderId: true, status: true },
    });
    const target =
      known ??
      (orderId
        ? await this.prisma.transfer.findFirst({
            where: { orderId, status: 'PENDING' },
            select: { id: true, orderId: true, status: true },
          })
        : null);
    if (!target) return false;
    if (target.status === 'SUCCEEDED') return true;

    await this.prisma.$transaction(async (tx) => {
      await tx.transfer.updateMany({
        where: { id: target.id, status: 'PENDING' },
        data: { status: 'SUCCEEDED', stripeTransferId: transferId },
      });
      await tx.order.updateMany({
        where: { id: target.orderId, payoutStatus: 'APPROVED' },
        data: { payoutStatus: 'TRANSFERRED' },
      });
      await this.audit.record(
        {
          actorId: null,
          action: 'payout.transferred',
          targetType: 'order',
          targetId: target.orderId,
          metadata: { by: 'webhook' },
        },
        tx,
      );
    });
    return true;
  }

  // Stripe took a transfer back. The payout is no longer done, and staff must look at it.
  // Stripe reports every reversal, including the ones staff start from our own refund screen.
  // fully is false when only part of the money was taken back.
  async transferReversed(transferId: string, fully: boolean): Promise<boolean> {
    const transfer = await this.prisma.transfer.findUnique({
      where: { stripeTransferId: transferId },
      select: { id: true, orderId: true },
    });
    if (!transfer) return false;
    if (!fully) {
      this.logger.warn(
        `Transfer ${transferId} was partly reversed. Check order ${transfer.orderId}.`,
      );
      return false;
    }
    this.logger.log(
      `Transfer ${transferId} reversed for order ${transfer.orderId}.`,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.transfer.update({
        where: { id: transfer.id },
        data: { status: 'REVERSED' },
      });
      // CANCELLED, never FAILED: a failed payout can be approved again, which would pay twice.
      await tx.order.updateMany({
        where: { id: transfer.orderId, payoutStatus: 'TRANSFERRED' },
        data: { payoutStatus: 'CANCELLED' },
      });
      await this.audit.record(
        {
          actorId: null,
          action: 'payout.transfer_reversed',
          targetType: 'order',
          targetId: transfer.orderId,
          metadata: {},
        },
        tx,
      );
    });
    return true;
  }

  // A restaurant's bank payout failed. Not our money, but the restaurant will ask about it.
  async bankPayoutFailed(accountId: string | undefined): Promise<boolean> {
    if (!accountId) return false;
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { stripeConnectedAccountId: accountId },
      select: { id: true },
    });
    if (!restaurant) return false;
    this.logger.error(`A bank payout failed for restaurant ${restaurant.id}.`);
    await this.audit.record({
      actorId: null,
      action: 'restaurant.bank_payout_failed',
      targetType: 'restaurant',
      targetId: restaurant.id,
      metadata: {},
    });
    return true;
  }
}
