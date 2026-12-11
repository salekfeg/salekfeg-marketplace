import {
  MAX_LINES,
  MAX_LINE_QUANTITY,
  calculateOrderTotals,
  type PricingLine,
  type PricingRules,
} from './order-money.js';

const collection: PricingRules = {
  fulfilment: 'COLLECTION',
  deliveryFeeInPence: 300,
  minimumOrderInPence: 1500,
  commissionBasisPoints: 0,
  serviceFeeInPence: 0,
};
const delivery: PricingRules = { ...collection, fulfilment: 'DELIVERY' };

function priced(lines: PricingLine[], rules: PricingRules) {
  const result = calculateOrderTotals(lines, rules);
  if (!result.ok) throw new Error(`expected a price, got ${result.reason}`);
  return result;
}

describe('calculateOrderTotals', () => {
  it('prices each line and adds them up', () => {
    const result = priced(
      [
        { unitPriceInPence: 850, quantity: 2 },
        { unitPriceInPence: 300, quantity: 1 },
      ],
      collection,
    );

    expect(result.lines.map((line) => line.lineTotalInPence)).toEqual([1700, 300]);
    expect(result.totals.subtotalInPence).toBe(2000);
  });

  it('ignores the delivery fee and the minimum for collection', () => {
    const result = priced([{ unitPriceInPence: 500, quantity: 1 }], collection);

    expect(result.totals).toMatchObject({
      subtotalInPence: 500,
      deliveryFeeInPence: 0,
      totalInPence: 500,
    });
  });

  it('adds the delivery fee for delivery', () => {
    const result = priced([{ unitPriceInPence: 2000, quantity: 1 }], delivery);

    expect(result.totals).toMatchObject({
      subtotalInPence: 2000,
      deliveryFeeInPence: 300,
      totalInPence: 2300,
    });
  });

  it('adds the service fee to collection and delivery orders', () => {
    const lines = [{ unitPriceInPence: 2000, quantity: 1 }];

    expect(priced(lines, { ...collection, serviceFeeInPence: 50 }).totals.totalInPence).toBe(2050);
    expect(priced(lines, { ...delivery, serviceFeeInPence: 50 }).totals.totalInPence).toBe(2350);
  });

  it('takes the commission from the food subtotal only, and the restaurant keeps the delivery fee', () => {
    const result = priced([{ unitPriceInPence: 2000, quantity: 1 }], {
      ...delivery,
      commissionBasisPoints: 1000,
      serviceFeeInPence: 50,
    });

    expect(result.totals).toMatchObject({
      commissionInPence: 200,
      restaurantEarningsInPence: 2000 - 200 + 300,
      totalInPence: 2350,
    });
  });

  it('rounds the commission half up', () => {
    const rules = { ...collection, commissionBasisPoints: 1000 };

    expect(priced([{ unitPriceInPence: 1005, quantity: 1 }], rules).totals.commissionInPence).toBe(101);
    expect(priced([{ unitPriceInPence: 1004, quantity: 1 }], rules).totals.commissionInPence).toBe(100);
  });

  it('charges no commission when the rate is zero', () => {
    const result = priced([{ unitPriceInPence: 999, quantity: 3 }], collection);

    expect(result.totals.commissionInPence).toBe(0);
    expect(result.totals.restaurantEarningsInPence).toBe(2997);
  });

  it('refuses an empty cart', () => {
    expect(calculateOrderTotals([], collection)).toEqual({ ok: false, reason: 'EMPTY_CART' });
  });

  it('allows 30 lines and refuses 31', () => {
    const line = { unitPriceInPence: 100, quantity: 1 };

    expect(calculateOrderTotals(Array(MAX_LINES).fill(line), collection).ok).toBe(true);
    expect(calculateOrderTotals(Array(MAX_LINES + 1).fill(line), collection)).toEqual({
      ok: false,
      reason: 'TOO_MANY_LINES',
    });
  });

  it.each([[0], [-1], [MAX_LINE_QUANTITY + 1], [1.5], [Number.NaN], [Infinity]])(
    'refuses the quantity %s',
    (quantity) => {
      expect(calculateOrderTotals([{ unitPriceInPence: 500, quantity }], collection)).toEqual({
        ok: false,
        reason: 'INVALID_QUANTITY',
      });
    },
  );

  it('accepts the smallest and the largest quantity', () => {
    expect(calculateOrderTotals([{ unitPriceInPence: 500, quantity: 1 }], collection).ok).toBe(true);
    expect(
      calculateOrderTotals([{ unitPriceInPence: 500, quantity: MAX_LINE_QUANTITY }], collection).ok,
    ).toBe(true);
  });

  it.each([[0], [-5], [8.5], [Number.NaN]])('refuses the price %s', (unitPriceInPence) => {
    expect(calculateOrderTotals([{ unitPriceInPence, quantity: 1 }], collection)).toEqual({
      ok: false,
      reason: 'INVALID_PRICE',
    });
  });

  it('refuses a delivery order below the minimum, and says what the minimum is', () => {
    expect(calculateOrderTotals([{ unitPriceInPence: 1000, quantity: 1 }], delivery)).toEqual({
      ok: false,
      reason: 'BELOW_MINIMUM',
      minimumInPence: 1500,
    });
  });

  it('accepts a delivery order of exactly the minimum', () => {
    expect(calculateOrderTotals([{ unitPriceInPence: 1500, quantity: 1 }], delivery).ok).toBe(true);
  });

  it('does not apply the minimum to collection', () => {
    expect(calculateOrderTotals([{ unitPriceInPence: 1000, quantity: 1 }], collection).ok).toBe(true);
  });

  it('never blocks an order when the minimum is zero', () => {
    const rules = { ...delivery, minimumOrderInPence: 0 };

    expect(calculateOrderTotals([{ unitPriceInPence: 1, quantity: 1 }], rules).ok).toBe(true);
  });

  it('always adds up, whatever the fulfilment, commission and lines', () => {
    const lineSets: PricingLine[][] = [
      [{ unitPriceInPence: 1, quantity: 1 }],
      [{ unitPriceInPence: 999, quantity: 3 }, { unitPriceInPence: 1250, quantity: 2 }],
      [{ unitPriceInPence: 1_000_000, quantity: 20 }],
    ];

    for (const fulfilment of ['COLLECTION', 'DELIVERY'] as const) {
      for (const commissionBasisPoints of [0, 1, 250, 1000, 3333, 5000, 10_000]) {
        for (const lines of lineSets) {
          const rules: PricingRules = {
            fulfilment,
            deliveryFeeInPence: 299,
            minimumOrderInPence: 0,
            commissionBasisPoints,
            serviceFeeInPence: 35,
          };
          const { totals } = priced(lines, rules);

          expect(totals.totalInPence).toBe(
            totals.subtotalInPence + totals.deliveryFeeInPence + totals.serviceFeeInPence,
          );
          expect(totals.commissionInPence).toBeGreaterThanOrEqual(0);
          expect(totals.commissionInPence).toBeLessThanOrEqual(totals.subtotalInPence);
          expect(totals.restaurantEarningsInPence).toBe(
            totals.subtotalInPence - totals.commissionInPence + totals.deliveryFeeInPence,
          );
        }
      }
    }
  });

  it('keeps full precision on the largest possible order', () => {
    const lines = Array(MAX_LINES).fill({
      unitPriceInPence: 1_000_000,
      quantity: MAX_LINE_QUANTITY,
    });

    const result = priced(lines, { ...collection, commissionBasisPoints: 3000 });

    expect(result.totals.subtotalInPence).toBe(600_000_000);
    expect(result.totals.commissionInPence).toBe(180_000_000);
  });

  it.each([
    [{ deliveryFeeInPence: -1 }],
    [{ deliveryFeeInPence: 2.5 }],
    [{ minimumOrderInPence: -1 }],
    [{ serviceFeeInPence: -1 }],
    [{ serviceFeeInPence: Number.NaN }],
    [{ commissionBasisPoints: -1 }],
    [{ commissionBasisPoints: 10_001 }],
    [{ commissionBasisPoints: 1.5 }],
  ])('throws on invalid settings %j', (override) => {
    expect(() =>
      calculateOrderTotals([{ unitPriceInPence: 500, quantity: 1 }], { ...collection, ...override }),
    ).toThrow(RangeError);
  });
});