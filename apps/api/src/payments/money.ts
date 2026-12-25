// Money rules shared by every payment feature. Everything is whole minor units (pence for GBP).
// There is no floating-point arithmetic anywhere in money code.

// The version of the commission terms a restaurant agrees to. Change it when the terms change,
// and every restaurant is asked to agree again.
export const COMMISSION_POLICY_VERSION = '2026-12-v1';

// After a restaurant marks an order completed, the customer has this long to confirm or report a
// problem. If they do neither and nothing is wrong, the order becomes ready for payout approval.
export const PAYOUT_WAIT_HOURS = 48;

// The platform rate when neither the restaurant nor the platform settings say otherwise: 10%.
export const DEFAULT_COMMISSION_BASIS_POINTS = 1000;

// Only currencies we have tested end to end. Each has two decimal places, which is the minor unit
// Stripe uses. A zero-decimal currency would need extra work before it is added here.
export const SUPPORTED_CURRENCIES = ['GBP'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const isSupportedCurrency = (
  value: string,
): value is SupportedCurrency =>
  (SUPPORTED_CURRENCIES as readonly string[]).includes(value);

const isBasisPoints = (value: number) =>
  Number.isSafeInteger(value) && value >= 0 && value <= 10_000;

// The restaurant's own rate wins. Then the platform's setting. Then the default.
export function effectiveCommissionBasisPoints(
  restaurantBasisPoints: number | null | undefined,
  platformBasisPoints: number | null | undefined,
): number {
  const chosen =
    restaurantBasisPoints ??
    platformBasisPoints ??
    DEFAULT_COMMISSION_BASIS_POINTS;
  if (!isBasisPoints(chosen)) {
    throw new RangeError(
      'A commission rate must be a whole number from 0 to 10000 basis points.',
    );
  }
  return chosen;
}

// Whole numbers only, rounding half up: 10% of 3 pence is 0, 10% of 5 pence is 1.
export function commissionOn(
  foodSubtotalInPence: number,
  basisPoints: number,
): number {
  if (!Number.isSafeInteger(foodSubtotalInPence) || foodSubtotalInPence < 0) {
    throw new RangeError(
      'The food subtotal must be a whole number of pence, zero or more.',
    );
  }
  if (!isBasisPoints(basisPoints)) {
    throw new RangeError(
      'A commission rate must be a whole number from 0 to 10000 basis points.',
    );
  }
  return Math.floor((foodSubtotalInPence * basisPoints + 5000) / 10_000);
}

// What Salekfeg sends the restaurant: the food minus the commission, plus the delivery fee the
// restaurant charges. The service fee is never part of it.
export function restaurantPayoutInPence(input: {
  foodSubtotalInPence: number;
  deliveryFeeInPence: number;
  commissionInPence: number;
}): number {
  const payout =
    input.foodSubtotalInPence -
    input.commissionInPence +
    input.deliveryFeeInPence;
  if (!Number.isSafeInteger(payout) || payout < 0) {
    throw new RangeError('The restaurant payout cannot be negative.');
  }
  return payout;
}
