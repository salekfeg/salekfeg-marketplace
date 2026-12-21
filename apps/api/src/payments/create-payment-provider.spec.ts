import { createPaymentProvider } from './create-payment-provider.js';
import { SimulatedPaymentProvider } from './simulated-payment.provider.js';

describe('createPaymentProvider', () => {
  it.each([[undefined], ['development'], ['test']])(
    'gives the simulator outside production (NODE_ENV %j), with a warning',
    (NODE_ENV) => {
      const setup = createPaymentProvider({ NODE_ENV });

      expect(setup.provider).toBeInstanceOf(SimulatedPaymentProvider);
      expect('warning' in setup && setup.warning).toContain('SIMULATOR');
    },
  );

  it('gives no provider in production when none is set, and says why', () => {
    const setup = createPaymentProvider({ NODE_ENV: 'production' });

    expect(setup).toEqual({
      provider: null,
      problem: 'No payment provider is configured, so orders cannot be taken.',
    });
  });

  it('never gives the simulator in production, even when it is asked for', () => {
    const setup = createPaymentProvider({
      NODE_ENV: 'production',
      PAYMENT_PROVIDER: 'simulated',
    });

    expect(setup.provider).toBeNull();
    expect('problem' in setup && setup.problem).toContain('refused');
  });

  it('gives no provider for one we have not built, in any environment', () => {
    for (const NODE_ENV of ['development', 'production']) {
      const setup = createPaymentProvider({
        NODE_ENV,
        PAYMENT_PROVIDER: 'paypal',
      });

      expect(setup.provider).toBeNull();
      expect('problem' in setup && setup.problem).toContain('not supported');
    }
  });

  it('gives a working simulator that charges the success token', async () => {
    const setup = createPaymentProvider({ NODE_ENV: 'development' });
    if (!setup.provider) throw new Error('expected a provider');

    const result = await setup.provider.charge({
      amountInPence: 1500,
      orderReference: 'SF-AAAAAAAA',
      paymentToken: 'sim_success',
    });

    expect(result.ok).toBe(true);
  });

  it('gives a separate simulator each time it is called, so tests do not share payments', async () => {
    const first = createPaymentProvider({ NODE_ENV: 'development' }).provider;
    const second = createPaymentProvider({ NODE_ENV: 'development' }).provider;

    expect(first).not.toBe(second);
  });

  it('builds the Stripe provider, which sends customers to a hosted page', () => {
    const setup = createPaymentProvider({
      NODE_ENV: 'production',
      PAYMENT_PROVIDER: 'stripe',
      STRIPE_SECRET_KEY: 'sk_test_x',
    });
    expect(setup.provider?.name).toBe('stripe');
    expect(setup.provider?.mode).toBe('redirect');
    expect(setup.provider?.requiresPayoutReadyRestaurant).toBe(true);
  });
});
