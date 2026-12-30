import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { type Prisma } from '../generated/prisma/client.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PAYOUT_GATEWAY, type PayoutGateway } from './payout-gateway.js';
import {
  PAYOUT_BLOCKER_MESSAGES,
  payoutBlockers,
  type PayoutBlocker,
} from './payout-rules.js';

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

export const PAYOUT_TABS = [
  'awaiting_confirmation',
  'awaiting_approval',
  'approved',
  'completed',
  'failed',
  'cancelled',
] as const;
export type PayoutTab = (typeof PAYOUT_TABS)[number];

const ACTIVE_ORDER = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
];

const TAB_FILTER: Record<PayoutTab, Prisma.OrderWhereInput> = {
  awaiting_confirmation: {
    paymentStatus: 'PAID',
    payoutStatus: 'NOT_ELIGIBLE',
    status: { in: ACTIVE_ORDER as never },
  },
  awaiting_approval: { payoutStatus: 'ELIGIBLE' },
  approved: { payoutStatus: 'APPROVED' },
  completed: { payoutStatus: 'TRANSFERRED' },
  failed: { payoutStatus: 'FAILED' },
  cancelled: {
    OR: [{ payoutStatus: 'CANCELLED' }, { paymentStatus: 'REFUNDED' }],
  },
};

const select = {
  id: true,
  reference: true,
  status: true,
  paymentStatus: true,
  payoutStatus: true,
  currency: true,
  customerName: true,
  subtotalInPence: true,
  deliveryFeeInPence: true,
  commissionBasisPoints: true,
  commissionInPence: true,
  restaurantEarningsInPence: true,
  customerConfirmedAt: true,
  completedAt: true,
  problemReportedAt: true,
  disputeStatus: true,
  disputeLossPaidBy: true,
  problemNote: true,
  restaurant: {
    select: {
      name: true,
      ownerId: true,
      stripeConnectedAccountId: true,
      stripeAccountStatus: true,
    },
  },
  payments: {
    where: {
      stripePaymentIntentId: { not: null },
      status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED'] },
    },
    select: { stripePaymentIntentId: true },
    take: 1,
  },
  transfers: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: {
      id: true,
      stripeTransferId: true,
      status: true,
      failureReason: true,
      idempotencyKey: true,
    },
  },
  refunds: {
    where: { status: { in: ['PENDING', 'DONE'] } },
    select: { status: true, amountInPence: true, paidBy: true },
  },
  payoutApprovals: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: {
      status: true,
      approvedAt: true,
      employee: { select: { firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.OrderSelect;

type Row = Prisma.OrderGetPayload<{ select: typeof select }>;

const maskAccount = (id: string | null) =>
  id ? `acct_…${id.slice(-4)}` : null;

// No money moves from here while a dispute is open, or once it has been lost.
const isDisputed = (status: string | null) =>
  status === 'OPEN' || status === 'LOST';

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger('Payouts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PAYOUT_GATEWAY) private readonly gateway: PayoutGateway | null,
    @Inject(PAYMENT_PROVIDER)
    private readonly payments: PaymentProvider | null,
  ) {}

  async list(admin: AuthenticatedUser, tab: PayoutTab) {
    const rows = await this.prisma.order.findMany({
      where: { ...TAB_FILTER[tab], placedAt: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select,
    });
    return rows.map((row) => this.view(row, admin.id));
  }

  async approve(
    admin: AuthenticatedUser,
    reference: string,
    ipAddress?: string,
  ) {
    const gateway = this.gateway;
    if (!gateway) {
      throw refusal(
        503,
        'PAYOUTS_NOT_CONFIGURED',
        'Payouts are not available right now.',
      );
    }
    const order = await this.find(reference);
    const blockers = this.blockers(order, admin.id);
    if (blockers.length > 0) {
      throw refusal(409, blockers[0]!, PAYOUT_BLOCKER_MESSAGES[blockers[0]!]);
    }

    await this.refuseIfDisputed(order);

    // A first approval creates the transfer record. A repeat after an unanswered request carries on
    // with the SAME record and key, so Stripe can only ever make one transfer.
    let transfer =
      order.payoutStatus === 'APPROVED' ? this.pending(order) : null;
    if (order.payoutStatus === 'APPROVED' && !transfer) {
      throw refusal(
        409,
        'PAYOUT_BUSY',
        'This payout is already being processed.',
      );
    }
    if (!transfer) transfer = await this.startApproval(admin, order, ipAddress);

    const intent = order.payments[0]?.stripePaymentIntentId;
    const result = await gateway.createTransfer({
      amountInPence: order.restaurantEarningsInPence,
      currency: order.currency,
      destinationAccountId: order.restaurant.stripeConnectedAccountId!,
      orderReference: order.reference,
      orderId: order.id,
      paymentIntentId: intent!,
      idempotencyKey: transfer.idempotencyKey,
    });

    if (result.ok) {
      await this.markTransferred(
        admin.id,
        order.id,
        order.reference,
        transfer.id,
        result.transferId,
      );
      return this.view(await this.find(reference), admin.id);
    }
    if (!result.definitive) {
      this.logger.error(
        `Transfer for ${order.reference} is unconfirmed: ${result.message}`,
      );
      throw refusal(
        503,
        'TRANSFER_UNCONFIRMED',
        'Stripe did not confirm the transfer. Press Approve again to check safely. It cannot pay twice.',
      );
    }
    await this.markFailed(
      admin.id,
      order.id,
      order.reference,
      transfer.id,
      result.message,
    );
    throw refusal(
      502,
      'TRANSFER_FAILED',
      'Stripe refused the transfer. See the payout for the reason.',
    );
  }

  // A staff member decides that a reported problem is settled, so the payout may go ahead.
  async clearProblem(
    admin: AuthenticatedUser,
    reference: string,
    note: string,
    ipAddress?: string,
  ) {
    const order = await this.find(reference);
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        problemReportedAt: { not: null },
        payoutStatus: { not: 'TRANSFERRED' },
      },
      data: { problemReportedAt: null, problemNote: null },
    });
    if (count !== 1)
      throw refusal(
        409,
        'NO_PROBLEM',
        'There is no open problem on this order.',
      );
    await this.audit.record({
      actorId: admin.id,
      action: 'payout.problem_cleared',
      targetType: 'order',
      targetId: order.id,
      metadata: { reference: order.reference, note },
      ipAddress,
    });
    return this.view(await this.find(reference), admin.id);
  }

  // Asks Stripe itself before money leaves, in case its dispute message is late or was missed.
  private async refuseIfDisputed(order: Row) {
    const intent = order.payments[0]?.stripePaymentIntentId;
    if (order.disputeStatus === 'WON' || !intent) return;
    if (!this.payments?.inspectPayment) return;
    const found = await this.payments.inspectPayment(intent);
    if (!found) {
      throw refusal(
        503,
        'DISPUTE_CHECK_FAILED',
        'Stripe could not be asked about disputes, so nothing was paid. Try again.',
      );
    }
    if (!found.disputed) return;
    await this.prisma.order.updateMany({
      where: { id: order.id, disputeStatus: null },
      data: { disputeStatus: 'OPEN' },
    });
    throw refusal(409, 'DISPUTE_OPEN', PAYOUT_BLOCKER_MESSAGES.DISPUTE_OPEN);
  }

  private blockers(order: Row, approverId: string): PayoutBlocker[] {
    return payoutBlockers({
      status: order.status,
      paymentStatus: order.paymentStatus,
      payoutStatus: order.payoutStatus,
      problemReportedAt: order.problemReportedAt,
      disputeStatus: order.disputeStatus,
      restaurantEarningsInPence: order.restaurantEarningsInPence,
      currency: order.currency,
      hasSuccessfulPayment: order.payments.length > 0,
      restaurant: order.restaurant,
      approverId,
    });
  }

  private pending(order: Row) {
    const latest = order.transfers[0];
    return latest && latest.status === 'PENDING' ? latest : null;
  }

  // One transaction: the order moves to APPROVED, who approved is recorded, and the transfer record
  // is made. Two people pressing at once cannot both get past the guarded update.
  private async startApproval(
    admin: AuthenticatedUser,
    order: Row,
    ipAddress?: string,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.order.updateMany({
          where: {
            id: order.id,
            payoutStatus: { in: ['ELIGIBLE', 'FAILED'] },
            problemReportedAt: null,
            // A dispute may have arrived since the page was read.
            disputeStatus: order.disputeStatus,
            // A part refund may have lowered the amount since the page was read.
            restaurantEarningsInPence: order.restaurantEarningsInPence,
          },
          data: { payoutStatus: 'APPROVED' },
        });
        if (count !== 1)
          throw refusal(
            409,
            'PAYOUT_BUSY',
            'This payout has already been approved.',
          );

        const unfinished = await tx.orderRefund.count({
          where: { orderId: order.id, status: 'PENDING' },
        });
        if (unfinished > 0)
          throw refusal(
            409,
            'REFUND_UNFINISHED',
            'Finish the part refund on this order first.',
          );

        const attempts = await tx.transfer.count({
          where: { orderId: order.id },
        });
        const transfer = await tx.transfer.create({
          data: {
            orderId: order.id,
            restaurantId: (
              await tx.restaurant.findUniqueOrThrow({
                where: { ownerId: order.restaurant.ownerId },
                select: { id: true },
              })
            ).id,
            amountInPence: order.restaurantEarningsInPence,
            currency: order.currency,
            status: 'PENDING',
            idempotencyKey: `transfer-${order.id}-${attempts + 1}`,
          },
          select: {
            id: true,
            stripeTransferId: true,
            status: true,
            failureReason: true,
            idempotencyKey: true,
          },
        });
        await tx.payoutApproval.create({
          data: { orderId: order.id, employeeId: admin.id, status: 'APPROVED' },
        });
        await this.audit.record(
          {
            actorId: admin.id,
            action: 'payout.approved',
            targetType: 'order',
            targetId: order.id,
            metadata: {
              reference: order.reference,
              amountInPence: order.restaurantEarningsInPence,
              attempt: attempts + 1,
            },
            ipAddress,
          },
          tx,
        );
        return transfer;
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // The database allows only one live transfer per order, so a second one lands here.
      if ((error as { code?: string }).code === 'P2002') {
        throw refusal(
          409,
          'PAYOUT_BUSY',
          'This payout has already been approved.',
        );
      }
      throw error;
    }
  }

  private async markTransferred(
    actorId: string,
    orderId: string,
    reference: string,
    transferRowId: string,
    stripeTransferId: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.transfer.updateMany({
        where: { id: transferRowId, status: 'PENDING' },
        data: { status: 'SUCCEEDED', stripeTransferId },
      });
      await tx.order.updateMany({
        where: { id: orderId, payoutStatus: 'APPROVED' },
        data: { payoutStatus: 'TRANSFERRED' },
      });
      await this.audit.record(
        {
          actorId,
          action: 'payout.transferred',
          targetType: 'order',
          targetId: orderId,
          metadata: { reference },
        },
        tx,
      );
    });
  }

  private async markFailed(
    actorId: string,
    orderId: string,
    reference: string,
    transferRowId: string,
    reason: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.transfer.updateMany({
        where: { id: transferRowId, status: 'PENDING' },
        data: { status: 'FAILED', failureReason: reason.slice(0, 300) },
      });
      await tx.order.updateMany({
        where: { id: orderId, payoutStatus: 'APPROVED' },
        data: { payoutStatus: 'FAILED' },
      });
      await this.audit.record(
        {
          actorId,
          action: 'payout.transfer_failed',
          targetType: 'order',
          targetId: orderId,
          metadata: { reference },
        },
        tx,
      );
    });
  }

  private async find(reference: string): Promise<Row> {
    const order = await this.prisma.order.findUnique({
      where: { reference },
      select,
    });
    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }

  private view(row: Row, adminId: string) {
    const transfer = row.transfers[0] ?? null;
    const approval = row.payoutApprovals[0] ?? null;
    const blockers = this.blockers(row, adminId);
    return {
      reference: row.reference,
      restaurantName: row.restaurant.name,
      customerName: row.customerName,
      currency: row.currency,
      foodSubtotalInPence: row.subtotalInPence,
      deliveryFeeInPence: row.deliveryFeeInPence,
      commissionPercent: row.commissionBasisPoints / 100,
      platformCommissionInPence: row.commissionInPence,
      restaurantEarningsInPence: row.restaurantEarningsInPence,
      orderStatus: row.status,
      paymentStatus: row.paymentStatus,
      payoutStatus: row.payoutStatus,
      customerConfirmedAt: row.customerConfirmedAt,
      completedAt: row.completedAt,
      problemNote: row.problemReportedAt
        ? (row.problemNote ?? 'A problem was reported.')
        : null,
      connectedAccount: maskAccount(row.restaurant.stripeConnectedAccountId),
      approval: approval && {
        status: approval.status,
        approvedAt: approval.approvedAt,
        approvedBy:
          `${approval.employee.firstName} ${approval.employee.lastName}`.trim(),
      },
      transfer: transfer && {
        status: transfer.status,
        stripeTransferId: transfer.stripeTransferId,
        failureReason: transfer.failureReason,
      },
      blockers: blockers.map((code) => ({
        code,
        message: PAYOUT_BLOCKER_MESSAGES[code],
      })),
      canApprove: blockers.length === 0,
      disputeStatus: row.disputeStatus,
      disputeLossPaidBy: row.disputeLossPaidBy,
      canSettleDispute:
        row.disputeStatus === 'LOST' &&
        !row.disputeLossPaidBy &&
        row.restaurant.ownerId !== adminId &&
        (row.payoutStatus === 'TRANSFERRED' ||
          row.payoutStatus === 'CANCELLED') &&
        (transfer?.status === 'SUCCEEDED' || transfer?.status === 'REVERSED'),
      refundedInPartInPence: row.refunds
        .filter((r) => r.status === 'DONE')
        .reduce((sum, r) => sum + r.amountInPence, 0),
      unfinishedRefund: row.refunds.find((r) => r.status === 'PENDING') ?? null,
      canPartRefund:
        !isDisputed(row.disputeStatus) &&
        row.status === 'COMPLETED' &&
        row.paymentStatus === 'PAID' &&
        row.restaurant.ownerId !== adminId &&
        ['NOT_ELIGIBLE', 'ELIGIBLE', 'FAILED', 'TRANSFERRED'].includes(
          row.payoutStatus,
        ),
      canRefund:
        !isDisputed(row.disputeStatus) &&
        row.paymentStatus === 'PAID' &&
        row.restaurant.ownerId !== adminId &&
        (row.payoutStatus === 'TRANSFERRED' ||
          row.payoutStatus === 'CANCELLED') &&
        (transfer?.status === 'SUCCEEDED' || transfer?.status === 'REVERSED'),
    };
  }
}
