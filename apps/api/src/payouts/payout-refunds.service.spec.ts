import { describe, expect, it, vi } from 'vitest';
import { PayoutRefundsService } from './payout-refunds.service.js';

const admin = { id: 'admin-1' } as never;
const ok = { ok: true as const, transferId: 'trr_1' };

function setup(start: Record<string, string> = {}) {
  const state = {
    paymentStatus: 'PAID',
    payoutStatus: 'TRANSFERRED',
    transferStatus: 'SUCCEEDED',
    ...start,
  };
  const actions: string[] = [];
  const prisma: any = {
    order: {
      findUnique: async () => ({
        id: 'o1',
        paymentStatus: state.paymentStatus,
        disputeStatus: (state as any).disputeStatus ?? null,
        disputeLossPaidBy: (state as any).disputeLossPaidBy ?? null,
        restaurantEarningsInPence: 900,
        refunds: [],
        payoutStatus: state.payoutStatus,
        restaurant: { ownerId: 'owner-1' },
        payments: [
          {
            id: 'p1',
            stripePaymentIntentId: 'pi_1',
            amountInPence: 1000,
            refundedInPence: 0,
          },
        ],
        transfers: [
          {
            id: 't1',
            stripeTransferId: 'tr_1',
            status: state.transferStatus,
          },
        ],
      }),
      updateMany: async ({ where, data }: any) => {
        if (where.payoutStatus && where.payoutStatus !== state.payoutStatus)
          return { count: 0 };
        Object.assign(state, data);
        return { count: 1 };
      },
    },
    transfer: {
      updateMany: async ({ data }: any) => {
        state.transferStatus = data.status;
      },
    },
    payment: { updateMany: async () => ({}) },
    auditLog: {
      count: async ({ where }: any) =>
        actions.filter((a) => a === where.action).length,
    },
    $transaction: async (work: any) => work(prisma),
  };
  const reverseTransfer = vi.fn(async (_r: unknown): Promise<any> => ok);
  const refund = vi.fn(async (_r: unknown): Promise<any> => ({
    ok: true,
    refundReference: 're_1',
  }));
  const service = new PayoutRefundsService(
    prisma,
    { record: async (e: any) => void actions.push(e.action) } as never,
    { reverseTransfer } as never,
    { refund } as never,
  );
  const run = (from: 'restaurant' | 'platform') =>
    service.refund(admin, 'SF-1', from, 'Food was missing');
  const settle = (from: 'restaurant' | 'platform') =>
    service.settleLostDispute(admin, 'SF-1', from, 'Bank sided with customer');
  return { state, reverseTransfer, refund, run, settle };
}

describe('refunding after the restaurant was paid', () => {
  it('takes the earnings back, then refunds the whole payment', async () => {
    const t = setup();
    await t.run('restaurant');
    expect(t.reverseTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ transferId: 'tr_1', amountInPence: 900 }),
    );
    expect(t.refund).toHaveBeenCalledWith({
      paymentReference: 'pi_1',
      amountInPence: 1000,
    });
    expect(t.state).toEqual({
      paymentStatus: 'REFUNDED',
      payoutStatus: 'CANCELLED',
      transferStatus: 'REVERSED',
    });
  });

  it('leaves the restaurant alone when Salekfeg pays', async () => {
    const t = setup();
    await t.run('platform');
    expect(t.reverseTransfer).not.toHaveBeenCalled();
    expect(t.state.payoutStatus).toBe('TRANSFERRED');
    expect(t.state.paymentStatus).toBe('REFUNDED');
  });

  it('does not refund the customer when the reversal is refused, and retries with a new key', async () => {
    const t = setup();
    t.reverseTransfer.mockResolvedValueOnce({
      ok: false,
      definitive: true,
      message: 'Insufficient funds.',
    });
    await expect(t.run('restaurant')).rejects.toMatchObject({ status: 409 });
    expect(t.refund).not.toHaveBeenCalled();
    expect(t.state.payoutStatus).toBe('TRANSFERRED');
    await t.run('restaurant');
    const keys = t.reverseTransfer.mock.calls.map(
      (c) => (c[0] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toEqual(['reversal-t1-1', 'reversal-t1-2']);
  });

  it('keeps an unanswered reversal unpayable and asks again with the same key', async () => {
    const t = setup();
    t.reverseTransfer.mockResolvedValueOnce({
      ok: false,
      definitive: false,
      message: 'timeout',
    });
    await expect(t.run('restaurant')).rejects.toMatchObject({ status: 503 });
    expect(t.state.payoutStatus).toBe('CANCELLED');
    await expect(t.run('platform')).rejects.toMatchObject({ status: 409 });
    expect(t.refund).not.toHaveBeenCalled();
    await t.run('restaurant');
    expect(t.reverseTransfer.mock.calls[0]).toEqual(
      t.reverseTransfer.mock.calls[1],
    );
  });

  it('does not reverse twice when only the refund failed', async () => {
    const t = setup();
    t.refund.mockResolvedValueOnce({ ok: false, reason: 'UNAVAILABLE' });
    await expect(t.run('restaurant')).rejects.toMatchObject({ status: 502 });
    await t.run('restaurant');
    expect(t.reverseTransfer).toHaveBeenCalledTimes(1);
    expect(t.state.paymentStatus).toBe('REFUNDED');
  });

  it('refuses an order that was never paid out', async () => {
    const t = setup({ payoutStatus: 'ELIGIBLE' });
    await expect(t.run('platform')).rejects.toMatchObject({ status: 409 });
    expect(t.refund).not.toHaveBeenCalled();
  });
});

describe('a dispute lost after the restaurant was paid', () => {
  const lost = () => setup({ disputeStatus: 'LOST' });

  it('takes the earnings back without refunding the customer again', async () => {
    const t = lost();
    await t.settle('restaurant');
    expect(t.reverseTransfer).toHaveBeenCalledTimes(1);
    expect(t.refund).not.toHaveBeenCalled();
    expect(t.state).toMatchObject({
      transferStatus: 'REVERSED',
      disputeLossPaidBy: 'restaurant',
    });
    await expect(t.settle('restaurant')).rejects.toMatchObject({ status: 409 });
  });

  it('records that Salekfeg covers it without touching Stripe', async () => {
    const t = lost();
    await t.settle('platform');
    expect(t.reverseTransfer).not.toHaveBeenCalled();
    expect(t.state).toMatchObject({ disputeLossPaidBy: 'platform' });
  });

  it('decides nothing when Stripe refuses the reversal', async () => {
    const t = lost();
    t.reverseTransfer.mockResolvedValueOnce({
      ok: false,
      definitive: true,
      message: 'Insufficient funds.',
    });
    await expect(t.settle('restaurant')).rejects.toMatchObject({ status: 409 });
    expect(t.state).toMatchObject({ payoutStatus: 'TRANSFERRED' });
    expect(t.state).not.toHaveProperty('disputeLossPaidBy');
  });
});
