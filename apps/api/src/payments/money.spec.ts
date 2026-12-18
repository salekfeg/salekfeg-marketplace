import { describe, expect, it } from 'vitest';
import {
  commissionOn,
  DEFAULT_COMMISSION_BASIS_POINTS,
  effectiveCommissionBasisPoints,
  isSupportedCurrency,
  restaurantPayoutInPence,
} from './money.js';

describe('commissionOn', () => {
  it('takes 10% of £100 of food', () => {
    expect(commissionOn(10_000, 1000)).toBe(1000);
  });
  it('rounds half up in whole pence', () => {
    expect(commissionOn(3, 1000)).toBe(0);
    expect(commissionOn(5, 1000)).toBe(1);
    expect(commissionOn(1234, 1000)).toBe(123);
  });
  it('allows 0% and 100%', () => {
    expect(commissionOn(999, 0)).toBe(0);
    expect(commissionOn(999, 10_000)).toBe(999);
  });
  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'refuses subtotal %s',
    (value) => {
      expect(() => commissionOn(value, 1000)).toThrow(RangeError);
    },
  );
  it.each([-1, 10_001, 10.5])('refuses rate %s', (value) => {
    expect(() => commissionOn(1000, value)).toThrow(RangeError);
  });
});

describe('effectiveCommissionBasisPoints', () => {
  it('prefers the restaurant, then the platform, then the default', () => {
    expect(effectiveCommissionBasisPoints(800, 1000)).toBe(800);
    expect(effectiveCommissionBasisPoints(null, 1200)).toBe(1200);
    expect(effectiveCommissionBasisPoints(null, null)).toBe(
      DEFAULT_COMMISSION_BASIS_POINTS,
    );
  });
  it('treats a restaurant rate of 0 as a real rate', () => {
    expect(effectiveCommissionBasisPoints(0, 1000)).toBe(0);
  });
  it('refuses a rate outside 0 to 10000', () => {
    expect(() => effectiveCommissionBasisPoints(20_000, 1000)).toThrow(
      RangeError,
    );
  });
});

describe('restaurantPayoutInPence', () => {
  it('pays £90 on £100 of food, and adds the delivery fee', () => {
    const base = { foodSubtotalInPence: 10_000, commissionInPence: 1000 };
    expect(restaurantPayoutInPence({ ...base, deliveryFeeInPence: 0 })).toBe(
      9000,
    );
    expect(restaurantPayoutInPence({ ...base, deliveryFeeInPence: 250 })).toBe(
      9250,
    );
  });
  it('never goes negative', () => {
    expect(() =>
      restaurantPayoutInPence({
        foodSubtotalInPence: 100,
        commissionInPence: 200,
        deliveryFeeInPence: 0,
      }),
    ).toThrow(RangeError);
  });
});

describe('isSupportedCurrency', () => {
  it('supports GBP only for now', () => {
    expect(isSupportedCurrency('GBP')).toBe(true);
    expect(isSupportedCurrency('USD')).toBe(false);
    expect(isSupportedCurrency('gbp')).toBe(false);
  });
});
