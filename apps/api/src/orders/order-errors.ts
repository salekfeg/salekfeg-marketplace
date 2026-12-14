import type { ChargeFailure } from '../payments/payment-provider.js';
import type { BuildFailureCode } from './order-builder.js';

// What the API answers for each way an order can be refused. The table covers EVERY code, so adding
// a new refusal without deciding its answer is a build error, not a surprise in production.
//   400: the request needs changing   404: nothing to order from   409: the situation prevents it
//   402: the payment was declined     503: payments are unavailable

const BUILD_STATUS: Record<BuildFailureCode, number> = {
  RESTAURANT_UNAVAILABLE: 404,
  PAUSED: 409,
  FULFILMENT_NOT_OFFERED: 409,
  NO_HOURS_SET: 409,
  CLOSED: 409,
  EMPTY_CART: 400,
  TOO_MANY_LINES: 400,
  INVALID_QUANTITY: 400,
  DUPLICATE_DISH: 400,
  POSTCODE_REQUIRED: 400,
  POSTCODE_INVALID: 400,
  OUTSIDE_DELIVERY_AREA: 400,
  DISH_NOT_FOUND: 409,
  DISH_UNAVAILABLE: 409,
  DISH_SOLD_OUT: 409,
  ALLERGENS_NOT_CONFIRMED: 409,
  BELOW_MINIMUM: 400,
  ORDER_TOO_LARGE: 400,
  INVALID_PRICE: 409,
};

const CHARGE_STATUS: Record<ChargeFailure, number> = {
  DECLINED: 402,
  INVALID_TOKEN: 400,
  INVALID_AMOUNT: 500,
  IDEMPOTENCY_CONFLICT: 409,
  UNAVAILABLE: 503,
};

export const BUILD_FAILURE_CODES = Object.keys(BUILD_STATUS) as BuildFailureCode[];
export const CHARGE_FAILURE_CODES = Object.keys(CHARGE_STATUS) as ChargeFailure[];

export function statusForBuildFailure(code: BuildFailureCode): number {
  return BUILD_STATUS[code];
}

export function statusForChargeFailure(reason: ChargeFailure): number {
  return CHARGE_STATUS[reason];
}