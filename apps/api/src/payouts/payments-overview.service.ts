import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SUPPORTED_CURRENCIES } from '../payments/money.js';

export const OVERVIEW_RANGES = ['7d', '30d', '90d', 'all'] as const;
export type OverviewRange = (typeof OVERVIEW_RANGES)[number];

const DAYS: Record<Exclude<OverviewRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

// Orders whose payout has not happened and will not be cancelled: the money Salekfeg still owes.
const OWED = ['NOT_ELIGIBLE', 'ELIGIBLE', 'APPROVED', 'FAILED'];

const TRANSFER_KEYS: Record<
  string,
  'completed' | 'failed' | 'reversed' | undefined
> = {
  SUCCEEDED: 'completed',
  FAILED: 'failed',
  REVERSED: 'reversed',
};

export interface CurrencyOverview {
  paymentsCollected: { count: number; amountInPence: number };
  refunds: { count: number; amountInPence: number };
  // Salekfeg's share of paid orders (commission plus any service fee), split by payout state.
  platformCommission: { paidOutInPence: number; pendingInPence: number };
  serviceFees: { amountInPence: number };
  // What restaurants earn: food minus commission, plus the delivery fee.
  restaurantEarnings: { paidOutInPence: number; pendingInPence: number };
  pendingPayouts: {
    count: number;
    amountInPence: number;
    awaitingConfirmation: number;
    awaitingApproval: number;
    approved: number;
    failed: number;
  };
  transfers: {
    completed: { count: number; amountInPence: number };
    failed: { count: number; amountInPence: number };
    reversed: { count: number; amountInPence: number };
  };
  disputes: { count: number; amountInPence: number };
}

const empty = (): CurrencyOverview => ({
  paymentsCollected: { count: 0, amountInPence: 0 },
  refunds: { count: 0, amountInPence: 0 },
  platformCommission: { paidOutInPence: 0, pendingInPence: 0 },
  serviceFees: { amountInPence: 0 },
  restaurantEarnings: { paidOutInPence: 0, pendingInPence: 0 },
  pendingPayouts: {
    count: 0,
    amountInPence: 0,
    awaitingConfirmation: 0,
    awaitingApproval: 0,
    approved: 0,
    failed: 0,
  },
  transfers: {
    completed: { count: 0, amountInPence: 0 },
    failed: { count: 0, amountInPence: 0 },
    reversed: { count: 0, amountInPence: 0 },
  },
  disputes: { count: 0, amountInPence: 0 },
});

// Totals for the administration dashboard. All money is whole pence, grouped by currency so
// different currencies are never added together.
@Injectable()
export class PaymentsOverviewService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(range: OverviewRange, now = new Date()) {
    const since =
      range === 'all'
        ? null
        : new Date(now.getTime() - DAYS[range] * 86_400_000);
    const gte = since ? { gte: since } : undefined;
    const result: Record<string, CurrencyOverview> = {};
    const of = (currency: string) => (result[currency] ??= empty());
    for (const currency of SUPPORTED_CURRENCIES) of(currency);

    const collected = await this.prisma.payment.groupBy({
      by: ['currency'],
      where: {
        status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        paidAt: gte,
      },
      _sum: { amountInPence: true },
      _count: { _all: true },
    });
    for (const row of collected) {
      of(row.currency).paymentsCollected = {
        count: row._count._all,
        amountInPence: row._sum.amountInPence ?? 0,
      };
    }

    const refunded = await this.prisma.payment.groupBy({
      by: ['currency'],
      where: { refundedInPence: { gt: 0 }, updatedAt: gte },
      _sum: { refundedInPence: true },
      _count: { _all: true },
    });
    for (const row of refunded) {
      of(row.currency).refunds = {
        count: row._count._all,
        amountInPence: row._sum.refundedInPence ?? 0,
      };
    }

    const orders = await this.prisma.order.groupBy({
      by: ['currency', 'payoutStatus', 'disputeStatus'],
      where: { paymentStatus: 'PAID', placedAt: gte ?? { not: null } },
      _sum: {
        commissionInPence: true,
        serviceFeeInPence: true,
        restaurantEarningsInPence: true,
      },
      _count: { _all: true },
    });
    for (const row of orders) {
      const o = of(row.currency);
      // A lost dispute takes the whole payment back, so Salekfeg keeps no commission or fee.
      // The restaurant's earnings stay unless they were recovered (that payout is CANCELLED).
      const lost = row.disputeStatus === 'LOST';
      const commission = lost ? 0 : (row._sum.commissionInPence ?? 0);
      const earnings = row._sum.restaurantEarningsInPence ?? 0;
      o.serviceFees.amountInPence += lost
        ? 0
        : (row._sum.serviceFeeInPence ?? 0);
      if (row.payoutStatus === 'TRANSFERRED') {
        o.platformCommission.paidOutInPence += commission;
        o.restaurantEarnings.paidOutInPence += earnings;
      } else if (OWED.includes(row.payoutStatus)) {
        o.platformCommission.pendingInPence += commission;
        o.restaurantEarnings.pendingInPence += earnings;
        o.pendingPayouts.count += row._count._all;
        o.pendingPayouts.amountInPence += earnings;
        if (row.payoutStatus === 'NOT_ELIGIBLE')
          o.pendingPayouts.awaitingConfirmation += row._count._all;
        if (row.payoutStatus === 'ELIGIBLE')
          o.pendingPayouts.awaitingApproval += row._count._all;
        if (row.payoutStatus === 'APPROVED')
          o.pendingPayouts.approved += row._count._all;
        if (row.payoutStatus === 'FAILED')
          o.pendingPayouts.failed += row._count._all;
      }
    }

    const transfers = await this.prisma.transfer.groupBy({
      by: ['currency', 'status'],
      where: { createdAt: gte },
      _sum: { amountInPence: true },
      _count: { _all: true },
    });
    for (const row of transfers) {
      const key = TRANSFER_KEYS[row.status];
      if (!key) continue; // a PENDING transfer is counted under approved payouts
      of(row.currency).transfers[key] = {
        count: row._count._all,
        amountInPence: row._sum.amountInPence ?? 0,
      };
    }

    const disputeLogs = await this.prisma.auditLog.findMany({
      where: { action: 'payment.dispute_opened', createdAt: gte },
      select: { targetId: true },
      take: 500,
    });
    const orderIds = [
      ...new Set(
        disputeLogs
          .map((log) => log.targetId)
          .filter((id): id is string => !!id),
      ),
    ];
    if (orderIds.length > 0) {
      const disputed = await this.prisma.order.groupBy({
        by: ['currency'],
        where: { id: { in: orderIds } },
        _sum: { totalInPence: true },
        _count: { _all: true },
      });
      for (const row of disputed) {
        of(row.currency).disputes = {
          count: row._count._all,
          amountInPence: row._sum.totalInPence ?? 0,
        };
      }
    }

    return { range, since, currencies: result };
  }
}
