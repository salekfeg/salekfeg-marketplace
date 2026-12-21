import { chooseProvider } from './payment-provider.js';

describe('chooseProvider', () => {
  it.each([[undefined], ['development'], ['test']])(
    'uses the simulator by default when NODE_ENV is %j',
    (NODE_ENV) => {
      expect(chooseProvider({ NODE_ENV })).toEqual({
        ok: true,
        name: 'simulated',
      });
    },
  );

  it('uses the simulator when it is asked for outside production', () => {
    expect(
      chooseProvider({
        NODE_ENV: 'development',
        PAYMENT_PROVIDER: 'simulated',
      }),
    ).toEqual({
      ok: true,
      name: 'simulated',
    });
  });

  it('refuses to guess a provider in production', () => {
    expect(chooseProvider({ NODE_ENV: 'production' })).toEqual({
      ok: false,
      reason: 'NOT_CONFIGURED',
    });
  });

  it('never lets the simulator run in production, even when it is asked for', () => {
    expect(
      chooseProvider({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'simulated' }),
    ).toEqual({
      ok: false,
      reason: 'SIMULATOR_IN_PRODUCTION',
    });
  });

  it.each([['development'], ['production']])(
    'refuses a provider we have not built (NODE_ENV %s)',
    (NODE_ENV) => {
      expect(chooseProvider({ NODE_ENV, PAYMENT_PROVIDER: 'paypal' })).toEqual({
        ok: false,
        reason: 'UNKNOWN_PROVIDER',
      });
    },
  );

  it.each([['development'], ['production']])(
    'allows stripe only when a Stripe key is set (NODE_ENV %s)',
    (NODE_ENV) => {
      expect(chooseProvider({ NODE_ENV, PAYMENT_PROVIDER: 'stripe' })).toEqual({
        ok: false,
        reason: 'NOT_CONFIGURED',
      });
      expect(
        chooseProvider({
          NODE_ENV,
          PAYMENT_PROVIDER: 'stripe',
          STRIPE_SECRET_KEY: 'sk_test_x',
        }),
      ).toEqual({ ok: true, name: 'stripe' });
    },
  );

  it('treats a blank setting as not set', () => {
    expect(
      chooseProvider({ NODE_ENV: 'development', PAYMENT_PROVIDER: '   ' }),
    ).toEqual({
      ok: true,
      name: 'simulated',
    });
    expect(
      chooseProvider({ NODE_ENV: 'production', PAYMENT_PROVIDER: '   ' }),
    ).toEqual({
      ok: false,
      reason: 'NOT_CONFIGURED',
    });
  });

  it('ignores capital letters and spaces around the name', () => {
    expect(
      chooseProvider({
        NODE_ENV: 'development',
        PAYMENT_PROVIDER: ' Simulated ',
      }),
    ).toEqual({
      ok: true,
      name: 'simulated',
    });
  });
});
