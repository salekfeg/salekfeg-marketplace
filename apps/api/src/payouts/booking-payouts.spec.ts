import { describe, expect, it, vi } from 'vitest';
import { BookingPayoutsService, chefEarnings } from './booking-payouts.js';

describe('what a chef is paid', () => {
  it('takes 10% of the cooking and nothing from the ingredients', () => {
    expect(chefEarnings(15_000, 5_000)).toBe(14_000);
    expect(chefEarnings(10_000, 0)).toBe(9_000);
  });
});

describe('cancelling a paid booking', () => {
  function setup(ok: boolean) {
    const updates: unknown[] = [];
    const refund = vi.fn(async () => ({ ok }));
    const prisma = {
      chefBooking: {
        findFirst: async () => ({
          id: 'b',
          status: 'CONFIRMED',
          priceInPence: 5000,
          stripePaymentIntentId: 'pi_1',
        }),
        updateMany: async () => ({ count: 1 }),
        update: async (args: unknown) => updates.push(args),
      },
    };
    const service = new BookingPayoutsService(
      prisma as never,
      { record: async () => {} } as never,
      null,
      { refund } as never,
    );
    const cancel = () => service.cancelByAdmin({ id: 'a' } as never, 'BK', 'x');
    return { updates, refund, cancel };
  }

  it('refunds the whole price, then marks it cancelled', async () => {
    const t = setup(true);
    await t.cancel();
    expect(t.refund).toHaveBeenCalledWith({
      paymentReference: 'pi_1',
      amountInPence: 5000,
    });
    expect(t.updates).toHaveLength(1);
  });

  it('does not mark it cancelled when the refund fails', async () => {
    const t = setup(false);
    await expect(t.cancel()).rejects.toThrow();
    expect(t.updates).toHaveLength(0);
  });
});
