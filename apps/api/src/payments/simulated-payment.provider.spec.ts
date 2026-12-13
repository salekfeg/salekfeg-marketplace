import type { ChargeRequest, ChargeResult, RefundResult } from './payment-provider.js';
import {
  SIMULATED_DECLINE_TOKEN,
  SIMULATED_OUTAGE_TOKEN,
  SIMULATED_SUCCESS_TOKEN,
  SimulatedPaymentProvider,
} from './simulated-payment.provider.js';

function paid(result: ChargeResult): string {
  if (!result.ok) throw new Error(`expected a payment, got ${result.reason}`);
  return result.paymentReference;
}

function refunded(result: RefundResult): string {
  if (!result.ok) throw new Error(`expected a refund, got ${result.reason}`);
  return result.refundReference;
}

describe('SimulatedPaymentProvider: charging', () => {
  let provider: SimulatedPaymentProvider;
  beforeEach(() => {
    provider = new SimulatedPaymentProvider();
  });

  const charge = (over: Partial<ChargeRequest> = {}) =>
    provider.charge({
      amountInPence: 1500,
      orderReference: 'SF-AAAAAAAA',
      paymentToken: SIMULATED_SUCCESS_TOKEN,
      ...over,
    });

  it('is called "simulated"', () => {
    expect(provider.name).toBe('simulated');
  });

  it('accepts the success token and gives a payment reference', async () => {
    expect(paid(await charge())).toMatch(/^sim_pay_[0-9a-f]{12}$/);
  });

  it('gives a different payment reference for each order', async () => {
    const first = paid(await charge({ orderReference: 'SF-AAAAAAAA' }));
    const second = paid(await charge({ orderReference: 'SF-BBBBBBBB' }));

    expect(first).not.toBe(second);
  });

  it('declines the decline token', async () => {
    const result = await charge({ paymentToken: SIMULATED_DECLINE_TOKEN });

    expect(result).toMatchObject({ ok: false, reason: 'DECLINED' });
    expect(result.ok === false && result.message.length > 0).toBe(true);
  });

  it('reports an outage for the outage token', async () => {
    expect(await charge({ paymentToken: SIMULATED_OUTAGE_TOKEN })).toMatchObject({
      ok: false,
      reason: 'UNAVAILABLE',
    });
  });

  it.each([[''], ['tok_visa'], ['4242424242424242'], ['SIM_SUCCESS']])(
    'refuses the token "%s" as not valid',
    async (paymentToken) => {
      expect(await charge({ paymentToken })).toMatchObject({
        ok: false,
        reason: 'INVALID_TOKEN',
      });
    },
  );

  it.each([[0], [-1], [1.5], [Number.NaN], [Infinity]])(
    'refuses the amount %s even with a good token',
    async (amountInPence) => {
      expect(await charge({ amountInPence })).toMatchObject({
        ok: false,
        reason: 'INVALID_AMOUNT',
      });
    },
  );

  it('checks the amount before the token', async () => {
    expect(
      await charge({ amountInPence: 0, paymentToken: SIMULATED_DECLINE_TOKEN }),
    ).toMatchObject({ ok: false, reason: 'INVALID_AMOUNT' });
  });

  it('does not charge twice for the same order and amount', async () => {
    const first = paid(await charge());
    const second = paid(await charge());

    expect(second).toBe(first);
  });

  it('refuses the same order with a different amount', async () => {
    paid(await charge({ amountInPence: 1500 }));

    expect(await charge({ amountInPence: 1600 })).toMatchObject({
      ok: false,
      reason: 'IDEMPOTENCY_CONFLICT',
    });
  });

  it('does not remember a declined payment, so the same order can be paid for again', async () => {
    expect(await charge({ paymentToken: SIMULATED_DECLINE_TOKEN })).toMatchObject({
      ok: false,
      reason: 'DECLINED',
    });

    expect(paid(await charge())).toMatch(/^sim_pay_/);
  });

  it('never repeats a token it does not recognise', async () => {
    const result = await charge({ paymentToken: 'tok_abc123SECRETVALUE' });

    expect(JSON.stringify(result)).not.toContain('abc123');
    expect(JSON.stringify(result)).not.toContain('SECRETVALUE');
  });
});

describe('SimulatedPaymentProvider: refunding', () => {
  let provider: SimulatedPaymentProvider;
  beforeEach(() => {
    provider = new SimulatedPaymentProvider();
  });

  const pay = async () =>
    paid(
      await provider.charge({
        amountInPence: 1500,
        orderReference: 'SF-AAAAAAAA',
        paymentToken: SIMULATED_SUCCESS_TOKEN,
      }),
    );

  it('refunds a payment in full', async () => {
    const paymentReference = await pay();

    const result = await provider.refund({ paymentReference, amountInPence: 1500 });

    expect(refunded(result)).toMatch(/^sim_ref_[0-9a-f]{12}$/);
  });

  it('gives the same refund reference when asked twice, and refunds once', async () => {
    const paymentReference = await pay();

    const first = refunded(await provider.refund({ paymentReference, amountInPence: 1500 }));
    const second = refunded(await provider.refund({ paymentReference, amountInPence: 1500 }));

    expect(second).toBe(first);
  });

  it('cannot refund a payment it does not know', async () => {
    expect(
      await provider.refund({ paymentReference: 'sim_pay_000000000000', amountInPence: 1500 }),
    ).toMatchObject({ ok: false, reason: 'NOT_FOUND' });
  });

  it('refuses to refund a different amount from the payment', async () => {
    const paymentReference = await pay();

    expect(await provider.refund({ paymentReference, amountInPence: 1000 })).toMatchObject({
      ok: false,
      reason: 'AMOUNT_MISMATCH',
    });
  });

  it.each([[0], [-5], [2.5]])('refuses the refund amount %s', async (amountInPence) => {
    const paymentReference = await pay();

    expect(await provider.refund({ paymentReference, amountInPence })).toMatchObject({
      ok: false,
      reason: 'INVALID_AMOUNT',
    });
  });

  it('does not know payments made through another provider object', async () => {
    const paymentReference = await pay();
    const other = new SimulatedPaymentProvider();

    expect(await other.refund({ paymentReference, amountInPence: 1500 })).toMatchObject({
      ok: false,
      reason: 'NOT_FOUND',
    });
  });
});