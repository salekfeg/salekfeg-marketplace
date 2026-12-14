import {
  BUILD_FAILURE_CODES,
  CHARGE_FAILURE_CODES,
  statusForBuildFailure,
  statusForChargeFailure,
} from './order-errors.js';

const BUILD_EXPECTED: Array<[string, number]> = [
  ['RESTAURANT_UNAVAILABLE', 404],
  ['PAUSED', 409],
  ['FULFILMENT_NOT_OFFERED', 409],
  ['NO_HOURS_SET', 409],
  ['CLOSED', 409],
  ['EMPTY_CART', 400],
  ['TOO_MANY_LINES', 400],
  ['INVALID_QUANTITY', 400],
  ['DUPLICATE_DISH', 400],
  ['POSTCODE_REQUIRED', 400],
  ['POSTCODE_INVALID', 400],
  ['OUTSIDE_DELIVERY_AREA', 400],
  ['DISH_NOT_FOUND', 409],
  ['DISH_UNAVAILABLE', 409],
  ['DISH_SOLD_OUT', 409],
  ['ALLERGENS_NOT_CONFIRMED', 409],
  ['BELOW_MINIMUM', 400],
  ['ORDER_TOO_LARGE', 400],
  ['INVALID_PRICE', 409],
];

const CHARGE_EXPECTED: Array<[string, number]> = [
  ['DECLINED', 402],
  ['INVALID_TOKEN', 400],
  ['INVALID_AMOUNT', 500],
  ['IDEMPOTENCY_CONFLICT', 409],
  ['UNAVAILABLE', 503],
];

describe('statusForBuildFailure', () => {
  it.each(BUILD_EXPECTED)('answers %s with HTTP %i', (code, status) => {
    expect(statusForBuildFailure(code as Parameters<typeof statusForBuildFailure>[0])).toBe(
      status,
    );
  });

  it('covers exactly the codes above, no more and no fewer', () => {
    expect([...BUILD_FAILURE_CODES].sort()).toEqual(BUILD_EXPECTED.map(([code]) => code).sort());
  });
});

describe('statusForChargeFailure', () => {
  it.each(CHARGE_EXPECTED)('answers %s with HTTP %i', (reason, status) => {
    expect(statusForChargeFailure(reason as Parameters<typeof statusForChargeFailure>[0])).toBe(
      status,
    );
  });
});

describe('every answer', () => {
  it('is an error, never a success', () => {
    for (const code of BUILD_FAILURE_CODES) {
      expect(statusForBuildFailure(code)).toBeGreaterThanOrEqual(400);
    }
    for (const reason of CHARGE_FAILURE_CODES) {
      expect(statusForChargeFailure(reason)).toBeGreaterThanOrEqual(400);
    }
  });
});