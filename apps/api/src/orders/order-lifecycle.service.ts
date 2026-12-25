import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  type Prisma,
} from '../generated/prisma/client.js';
import { PAYOUT_WAIT_HOURS } from '../payments/money.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { requiresRefund } from './order-status.js';

export const EXPIRY_CHECK_MS = 30_000;
export const EXPIRED_REASON =
  'The restaurant did not accept the order in time.';
const BATCH = 50;
const NEVER_PAID_OUT: OrderStatus[] = [
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED,
  OrderStatus.EXPIRED,
];
const STALE_UNPAID_MS = 60 * 60_000;

// What is needed to move an order and give the money back.
export const movableOrderSelect = {
  id: true,
  reference: true,
  status: true,
  fulfilment: true,
  paymentStatus: true,
  paymentReference: true,
  totalInPence: true,
} as const;

export interface MovableOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentReference: string | null;
  totalInPence: number;
}

export interface Move {
  to: OrderStatus;
  actorId: string | null; // null means the system did it
  reason?: string | null;
  data?: Prisma.OrderUpdateManyMutationInput;
  // Extra condition that must still hold at the moment of the write.
  where?: Prisma.OrderWhereInput;
  ipAddress?: string;
}

// The one place that changes a placed order's status. Whether the actor MAY make the move is
// checked by the caller with checkMove.
@Injectable()
export class OrderLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Orders');
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider | null,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), EXPIRY_CHECK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // Returns false when someone else changed the order first. Then nothing is written or refunded.
  async move(order: MovableOrder, move: Move): Promise<boolean> {
    const moved = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { ...move.where, id: order.id, status: order.status },
        data: {
          ...move.data,
          status: move.to,
          statusReason: move.reason ?? null,
          // An order that ends without being completed is never paid out.
          ...(NEVER_PAID_OUT.includes(move.to)
            ? { payoutStatus: PayoutStatus.CANCELLED }
            : {}),
        },
      });
      if (count !== 1) return false;
      await this.audit.record(
        {
          actorId: move.actorId,
          action: `order.${move.to.toLowerCase()}`,
          targetType: 'order',
          targetId: order.id,
          metadata: { reference: order.reference, from: order.status },
          ipAddress: move.ipAddress,
        },
        tx,
      );
      return true;
    });

    // Refunded only after the status is saved, so only the winner of a race refunds.
    if (moved && requiresRefund(move.to, order.paymentStatus))
      await this.refund(order);
    return moved;
  }

  // A failed refund leaves the order as PAID, and the timer tries again.
  async refund(order: MovableOrder): Promise<void> {
    try {
      if (!this.payments || !order.paymentReference)
        throw new Error('No way to refund.');
      const result = await this.payments.refund({
        paymentReference: order.paymentReference,
        amountInPence: order.totalInPence,
      });
      if (!result.ok) throw new Error(result.reason);
      await this.prisma.order.updateMany({
        where: { id: order.id, paymentStatus: PaymentStatus.PAID },
        data: { paymentStatus: PaymentStatus.REFUNDED },
      });
      await this.prisma.payment.updateMany({
        where: { orderId: order.id, status: 'SUCCEEDED' },
        data: { status: 'REFUNDED', refundedInPence: order.totalInPence },
      });
    } catch (error) {
      this.logger.error(
        `Refund still owed for order ${order.reference}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Gives back a payment that belongs to no order we can use, such as a second payment for an
  // order that is already paid. Returns true when the provider refunded it.
  async refundPaymentIntent(
    paymentReference: string,
    amountInPence: number,
  ): Promise<boolean> {
    try {
      if (!this.payments) return false;
      const result = await this.payments.refund({
        paymentReference,
        amountInPence,
      });
      return result.ok;
    } catch (error) {
      this.logger.error(
        `Refund of ${paymentReference} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  // A completed, paid order the customer has neither confirmed nor complained about becomes ready
  // for payout approval after the waiting time. Staff still approve it.
  private async makeOldCompletedOrdersEligible(now: Date) {
    const before = new Date(now.getTime() - PAYOUT_WAIT_HOURS * 3_600_000);
    const waiting = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        payoutStatus: PayoutStatus.NOT_ELIGIBLE,
        problemReportedAt: null,
        completedAt: { lte: before },
      },
      select: { id: true, reference: true },
      take: BATCH,
    });
    for (const order of waiting) {
      const { count } = await this.prisma.order.updateMany({
        where: {
          id: order.id,
          payoutStatus: PayoutStatus.NOT_ELIGIBLE,
          problemReportedAt: null,
        },
        data: { payoutStatus: PayoutStatus.ELIGIBLE },
      });
      if (count === 1) {
        await this.audit.record({
          actorId: null,
          action: 'payout.eligible',
          targetType: 'order',
          targetId: order.id,
          metadata: { reference: order.reference, by: 'waiting_time' },
        });
      }
    }
  }

  // Expires orders nobody accepted, then retries refunds that are still owed.
  async sweep(now = new Date()): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const overdue = await this.prisma.order.findMany({
        where: { status: OrderStatus.PLACED, expiresAt: { lte: now } },
        select: movableOrderSelect,
        take: BATCH,
      });
      for (const order of overdue) {
        await this.move(order, {
          to: OrderStatus.EXPIRED,
          actorId: null,
          reason: EXPIRED_REASON,
        });
      }

      // A hosted checkout lasts 30 minutes. An unpaid order older than an hour will never be paid.
      if (this.payments?.mode === 'redirect') {
        const unpaid = new Date(now.getTime() - STALE_UNPAID_MS);
        await this.prisma.order.updateMany({
          where: {
            status: OrderStatus.PENDING_PAYMENT,
            createdAt: { lte: unpaid },
          },
          data: {
            status: OrderStatus.CANCELLED,
            paymentStatus: PaymentStatus.FAILED,
            statusReason: 'Payment was not completed.',
          },
        });
      }

      await this.makeOldCompletedOrdersEligible(now);

      const owed = await this.prisma.order.findMany({
        where: {
          status: {
            in: [
              OrderStatus.CANCELLED,
              OrderStatus.REJECTED,
              OrderStatus.EXPIRED,
            ],
          },
          paymentStatus: PaymentStatus.PAID,
        },
        select: movableOrderSelect,
        orderBy: { updatedAt: 'asc' },
        take: BATCH,
      });
      for (const order of owed) await this.refund(order);
    } catch (error) {
      this.logger.error(
        'The order timer failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.busy = false;
    }
  }
}
