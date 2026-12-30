import { describe, expect, it, vi } from 'vitest';
import { PayoutRefundsService } from './payout-refunds.service.js';

const admin = { id: 'admin-1' } as never;

// A 2,000p order: all food, 10% commission, so the restaurant is due 1,800p.
function setup(payoutStatus = 'TRANSFERRED') {
  const order: any = {
    id: 'o1',
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    payoutStatus,
    subtotalInPence: 2000,
    commissionBasisPoints: 1000,
    commissionInPence: 200,
    restaurantEarningsInPence: 1800,
    restaurant: { ownerId: 'owner-1' },
    refunds: [] as any[],
    payments: [
      {
        id: 'p1',
        stripePaymentIntentId: 'pi_1',
        amountInPence: 2000,
        refundedInPence: 0,
      },
    ],
    transfers: [{ stripeTransferId: 'tr_1', status: 'SUCCEEDED' }],
  };
  const change = (row: any, data: any) => {
    for (const [key, value] of Object.entries<any>(data))
      row[key] = value?.decrement ? row[key] - value.decrement : value;
  };
  const prisma: any = {
    order: {
      findUnique: async () => structuredClone(order),
      updateMany: async ({ data }: any) => {
        change(order, data);
        return { count: 1 };
      },
    },
    orderRefund: {
      create: async ({ data }: any) => {
        const row = {
          ...data,
          id: `r${order.refunds.length + 1}`,
          status: 'PENDING',
          reversalId: null,
        };
        order.refunds.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) =>
        change(
          order.refunds.find((r: any) => r.id === where.id),
          data,
        ),
      updateMany: async ({ where, data }: any) => {
        change(
          order.refunds.find((r: any) => r.id === where.id),
          data,
        );
        return { count: 1 };
      },
    },
    payment: {
      updateMany: async ({ data }: any) => change(order.payments[0], data),
    },
    auditLog: { count: async () => 0 },
    $transaction: async (work: any) => work(prisma),
  };
  const reverseTransfer = vi.fn(async (_r: unknown): Promise<any> => ({
    ok: true,
    transferId: 'trr_1',
  }));
  const refund = vi.fn(async (_r: unknown): Promise<any> => ({
    ok: true,
    refundReference: 're',
  }));
  const service = new PayoutRefundsService(
    prisma,
    { record: async () => {} } as never,
    { reverseTransfer } as never,
    { refund } as never,
  );
  const run = (amount: number, from: 'restaurant' | 'platform') =>
    service.refundPart(admin, 'SF-1', amount, from, 'One dish missing');
  return { order, reverseTransfer, refund, run };
}

describe('part refunds', () => {
  it('takes back the food price less commission after the payout', async () => {
    const t = setup();
    await t.run(500, 'restaurant');
    expect(t.reverseTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amountInPence: 450 }),
    );
    expect(t.order.restaurantEarningsInPence).toBe(1350);
    expect(t.order.commissionInPence).toBe(150);
    expect(t.order.payments[0].refundedInPence).toBe(500);
  });

  it('only lowers what is due when the restaurant is not paid yet', async () => {
    const t = setup('ELIGIBLE');
    await t.run(500, 'restaurant');
    expect(t.reverseTransfer).not.toHaveBeenCalled();
    expect(t.order.restaurantEarningsInPence).toBe(1350);
  });

  it('leaves the restaurant alone when Salekfeg pays', async () => {
    const t = setup();
    await t.run(500, 'platform');
    expect(t.reverseTransfer).not.toHaveBeenCalled();
    expect(t.order.restaurantEarningsInPence).toBe(1800);
  });

  it('treats two refunds of the same size as two', async () => {
    const t = setup();
    await t.run(500, 'restaurant');
    await t.run(500, 'restaurant');
    const keys = t.refund.mock.calls.map((c: any) => c[0].idempotencyKey);
    expect(keys).toEqual(['partial-refund-r1', 'partial-refund-r2']);
    expect(t.order.payments[0].refundedInPence).toBe(1000);
  });

  it('finishes an interrupted refund without taking money twice', async () => {
    const t = setup();
    t.refund.mockResolvedValueOnce({ ok: false, reason: 'UNAVAILABLE' });
    await expect(t.run(500, 'restaurant')).rejects.toMatchObject({
      status: 502,
    });
    await expect(t.run(300, 'restaurant')).rejects.toMatchObject({
      status: 409,
    });
    await t.run(500, 'restaurant');
    expect(t.reverseTransfer).toHaveBeenCalledTimes(1);
    expect(t.order.restaurantEarningsInPence).toBe(1350);
  });

  it('refuses the whole payment or more', async () => {
    const t = setup();
    await expect(t.run(2000, 'platform')).rejects.toMatchObject({
      status: 409,
    });
    expect(t.refund).not.toHaveBeenCalled();
  });
});
