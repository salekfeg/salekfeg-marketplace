import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { StripePaymentProvider } from './stripe-payment.provider.js';

function fakeStripe() {
  const create = vi.fn(async (..._args: unknown[]) => ({
    id: 'cs_1',
    url: 'https://checkout.stripe.test/cs_1',
  }));
  const refund = vi.fn(async (..._args: unknown[]) => ({ id: 're_1' }));
  const client = {
    checkout: { sessions: { create } },
    refunds: { create: refund },
  } as unknown as Stripe;
  return {
    provider: new StripePaymentProvider('sk_test_x', client),
    create,
    refund,
  };
}

const request = {
  orderId: 'o1',
  orderReference: 'SF-AAAAAAAA',
  amountInPence: 1800,
  currency: 'GBP',
  customerEmail: 'ada@example.com',
  successUrl: 'https://x.test/ok',
  cancelUrl: 'https://x.test/no',
  idempotencyKey: 'checkout-o1',
};

describe('StripePaymentProvider', () => {
  it('creates the checkout on Salekfeg’s own account, for exactly the order total', async () => {
    const { provider, create } = fakeStripe();
    const result = await provider.createCheckout(request);
    expect(result).toEqual({
      ok: true,
      sessionId: 'cs_1',
      url: 'https://checkout.stripe.test/cs_1',
    });

    const [params, options] = create.mock.calls[0] as [
      Record<string, any>,
      Record<string, unknown>,
    ];
    expect(params.mode).toBe('payment');
    expect(params.line_items).toEqual([
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({
          currency: 'gbp',
          unit_amount: 1800,
        }),
      }),
    ]);
    // The order is found again from this, never from anything the browser sends.
    expect(params.metadata).toEqual({
      orderId: 'o1',
      orderReference: 'SF-AAAAAAAA',
    });
    expect(params.payment_intent_data.metadata).toEqual({
      orderId: 'o1',
      orderReference: 'SF-AAAAAAAA',
    });

    // Separate charges and transfers: no restaurant account is involved in taking the payment.
    const everything = JSON.stringify({ params, options });
    expect(everything).not.toMatch(
      /on_behalf_of|transfer_data|application_fee|stripeAccount|stripe_account/,
    );
    expect(Object.keys(options)).toEqual(['idempotencyKey']);
    expect(options.idempotencyKey).toBe('checkout-o1');
  });

  it('gives the customer 30 minutes to pay', async () => {
    const { provider, create } = fakeStripe();
    await provider.createCheckout(request);
    const [params] = create.mock.calls[0] as [{ expires_at: number }];
    const minutes = (params.expires_at - Date.now() / 1000) / 60;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThanOrEqual(30);
  });

  it('reports a Stripe failure instead of throwing', async () => {
    const { provider, create } = fakeStripe();
    create.mockRejectedValueOnce(new Error('network down'));
    expect(await provider.createCheckout(request)).toEqual({
      ok: false,
      reason: 'UNAVAILABLE',
      message: 'network down',
    });
  });

  it('refunds the payment on Salekfeg’s account, once per payment and amount', async () => {
    const { provider, refund } = fakeStripe();
    const result = await provider.refund({
      paymentReference: 'pi_1',
      amountInPence: 1800,
    });
    expect(result).toEqual({ ok: true, refundReference: 're_1' });
    expect(refund).toHaveBeenCalledWith(
      { payment_intent: 'pi_1', amount: 1800 },
      { idempotencyKey: 'refund-pi_1-1800' },
    );
  });

  it('never takes a payment from a token sent by the browser', async () => {
    const { provider } = fakeStripe();
    const result = await provider.charge({
      amountInPence: 100,
      orderReference: 'SF-A',
      paymentToken: 'tok_x',
    });
    expect(result.ok).toBe(false);
  });
});

describe('StripePaymentProvider.findCheckout', () => {
  const lookup = (session: { status: string; url: string | null }) =>
    new StripePaymentProvider('sk_test_x', {
      checkout: { sessions: { retrieve: async () => session } },
    } as unknown as Stripe).findCheckout('cs_1');

  it('gives back the address of an open checkout', async () => {
    expect(await lookup({ status: 'open', url: 'https://x.test/p' })).toEqual({
      state: 'open',
      url: 'https://x.test/p',
    });
  });

  it('tells a paid checkout apart from an expired one', async () => {
    expect(await lookup({ status: 'complete', url: null })).toEqual({
      state: 'paid',
    });
    expect(await lookup({ status: 'expired', url: null })).toEqual({
      state: 'expired',
    });
  });
});
