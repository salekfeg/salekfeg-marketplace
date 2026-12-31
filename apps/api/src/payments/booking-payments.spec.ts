import { describe, expect, it, vi } from 'vitest';
import { BookingPaymentsService } from './booking-payments.js';

function setup(status: string) {
  const booking = { status, priceInPence: 5000, stripePaymentIntentId: null };
  const refund = vi.fn(async () => ({ ok: true }));
  const prisma = {
    chefBooking: {
      findUnique: async () => ({ ...booking }),
      updateMany: async ({ where, data }: any) => {
        if (booking.status !== where.status) return { count: 0 };
        if (booking.priceInPence !== where.priceInPence) return { count: 0 };
        Object.assign(booking, data);
        return { count: 1 };
      },
    },
  };
  const service = new BookingPaymentsService(
    prisma as never,
    { record: async () => {} } as never,
    { refund } as never,
  );
  return { booking, refund, service };
}

describe('a chef booking payment', () => {
  it('confirms the booking, once', async () => {
    const t = setup('AWAITING_PAYMENT');
    await t.service.confirm('b1', 'pi_1', 5000, 'gbp');
    await t.service.confirm('b1', 'pi_1', 5000, 'gbp');
    expect(t.booking.status).toBe('CONFIRMED');
    expect(t.refund).not.toHaveBeenCalled();
  });

  it('does not refund when the webhook and the page check collide', async () => {
    const t = setup('AWAITING_PAYMENT');
    await Promise.all([
      t.service.confirm('b1', 'pi_1', 5000, 'gbp'),
      t.service.confirm('b1', 'pi_1', 5000, 'gbp'),
    ]);
    expect(t.refund).not.toHaveBeenCalled();
  });

  it('refunds a payment that lands on a cancelled booking', async () => {
    const t = setup('CANCELLED');
    await t.service.confirm('b1', 'pi_1', 5000, 'gbp');
    expect(t.booking.status).toBe('CANCELLED');
    expect(t.refund).toHaveBeenCalledWith({
      paymentReference: 'pi_1',
      amountInPence: 5000,
    });
  });
});
