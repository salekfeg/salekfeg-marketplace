import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { StripePayoutGateway } from './stripe-payout.gateway.js';

function fakeStripe(latestCharge: unknown = 'ch_1') {
  const retrieve = vi.fn(async (..._a: unknown[]) => ({
    latest_charge: latestCharge,
  }));
  const create = vi.fn(async (..._a: unknown[]) => ({ id: 'tr_1' }));
  const client = {
    paymentIntents: { retrieve },
    transfers: { create },
  } as unknown as Stripe;
  return {
    gateway: new StripePayoutGateway('sk_test_x', client),
    retrieve,
    create,
  };
}

const request = {
  amountInPence: 1620,
  currency: 'GBP',
  destinationAccountId: 'acct_1',
  orderReference: 'SF-AAAAAAAA',
  orderId: 'o1',
  paymentIntentId: 'pi_1',
  idempotencyKey: 'transfer-o1-1',
};

describe('StripePayoutGateway', () => {
  it('sends the exact amount to the restaurant from Salekfeg’s own balance, once per key', async () => {
    const { gateway, create, retrieve } = fakeStripe();
    expect(await gateway.createTransfer(request)).toEqual({
      ok: true,
      transferId: 'tr_1',
    });
    expect(retrieve).toHaveBeenCalledWith('pi_1');
    expect(create).toHaveBeenCalledWith(
      {
        amount: 1620,
        currency: 'gbp',
        destination: 'acct_1',
        source_transaction: 'ch_1',
        transfer_group: 'SF-AAAAAAAA',
        metadata: { orderId: 'o1', orderReference: 'SF-AAAAAAAA' },
      },
      { idempotencyKey: 'transfer-o1-1' },
    );
  });

  it('accepts a charge given as an object', async () => {
    const { gateway, create } = fakeStripe({ id: 'ch_9' });
    await gateway.createTransfer(request);
    const [params] = create.mock.calls[0] as unknown as [
      { source_transaction: string },
    ];
    expect(params.source_transaction).toBe('ch_9');
  });

  it('refuses, without sending anything, when the payment has no charge', async () => {
    const { gateway, create } = fakeStripe(null);
    const result = await gateway.createTransfer(request);
    expect(result).toMatchObject({ ok: false, definitive: true });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    [400, true],
    [402, true],
    [404, true],
    [409, false],
    [429, false],
    [500, false],
    [undefined, false],
  ])(
    'treats a Stripe answer of %s as definitive: %s',
    async (statusCode, definitive) => {
      const { gateway, create } = fakeStripe();
      create.mockRejectedValueOnce(
        Object.assign(new Error('nope'), { statusCode }),
      );
      expect(await gateway.createTransfer(request)).toEqual({
        ok: false,
        definitive,
        message: 'nope',
      });
    },
  );
});
