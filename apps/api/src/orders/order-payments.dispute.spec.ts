import { describe, expect, it, vi } from 'vitest';
import { OrderPaymentsService } from './order-payments.service.js';

// The order of events seen in real use: the dispute arrives before the payment is saved.
function setup(found: { orderId: string; disputed: boolean } | null) {
  const updateMany = vi.fn(async (_args: unknown) => ({ count: 1 }));
  const prisma = {
    payment: { findUnique: async () => null },
    order: { findUnique: async () => null, updateMany },
  };
  const service = new OrderPaymentsService(
    prisma as never,
    { record: async () => {} } as never,
    {} as never,
    { inspectPayment: async () => found } as never,
  );
  return { service, updateMany };
}

describe('a dispute that arrives before its payment is saved', () => {
  it('still marks the right order', async () => {
    const { service, updateMany } = setup({ orderId: 'o1', disputed: true });
    await service.recordDispute('pi_1', 'du_1');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { disputeStatus: 'OPEN', disputeId: 'du_1' },
    });
  });

  it('fails, so Stripe sends it again, when it cannot be looked up', async () => {
    const { service, updateMany } = setup(null);
    await expect(service.recordDispute('pi_1', 'du_1')).rejects.toThrow();
    expect(updateMany).not.toHaveBeenCalled();
  });
});
