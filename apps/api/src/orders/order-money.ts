// The order-total calculation. It is plain arithmetic on whole pence, so it can be tested without a
// database. The server ALWAYS works the money out itself from current prices. The browser only ever
// sends dish ids and quantities.

export const MAX_LINES = 30;
export const MAX_LINE_QUANTITY = 20;
const MAX_BASIS_POINTS = 10_000; // 100%

export type Fulfilment = 'COLLECTION' | 'DELIVERY';

export interface PricingLine {
  unitPriceInPence: number;
  quantity: number;
}

export interface PricedLine extends PricingLine {
  lineTotalInPence: number;
}

export interface PricingRules {
  fulfilment: Fulfilment;
  // Charged on delivery orders only.
  deliveryFeeInPence: number;
  // Applies to delivery orders only, and is compared with the food subtotal.
  minimumOrderInPence: number;
  // The platform's share of the food subtotal, in basis points: 1000 means 10%.
  commissionBasisPoints: number;
  // A fixed fee added to every order for the customer.
  serviceFeeInPence: number;
}

export interface OrderTotals {
  subtotalInPence: number;
  deliveryFeeInPence: number;
  serviceFeeInPence: number;
  totalInPence: number;
  commissionInPence: number;
  // What the restaurant earns before payment costs: the food minus the commission, plus the
  // delivery fee it charges.
  restaurantEarningsInPence: number;
}

export type PricingFailure =
  | 'EMPTY_CART'
  | 'TOO_MANY_LINES'
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'BELOW_MINIMUM';

export type PricingResult =
  | { ok: true; lines: PricedLine[]; totals: OrderTotals }
  | { ok: false; reason: PricingFailure; minimumInPence?: number };

const isMoney = (value: number) => Number.isSafeInteger(value) && value >= 0;

// Settings come from our own database, so a bad value is a bug to fix, not a customer mistake.
function assertRules(rules: PricingRules): void {
  if (
    !isMoney(rules.deliveryFeeInPence) ||
    !isMoney(rules.minimumOrderInPence) ||
    !isMoney(rules.serviceFeeInPence)
  ) {
    throw new RangeError(
      'Fees and the minimum order must be whole numbers of pence, zero or more.',
    );
  }
  if (
    !Number.isSafeInteger(rules.commissionBasisPoints) ||
    rules.commissionBasisPoints < 0 ||
    rules.commissionBasisPoints > MAX_BASIS_POINTS
  ) {
    throw new RangeError('The commission must be a whole number from 0 to 10000 basis points.');
  }
}

// Rounds half up using whole numbers only, so there is no floating-point drift.
function commissionOf(subtotalInPence: number, basisPoints: number): number {
  return Math.floor((subtotalInPence * basisPoints + 5000) / 10_000);
}

export function calculateOrderTotals(
  lines: readonly PricingLine[],
  rules: PricingRules,
): PricingResult {
  assertRules(rules);

  if (lines.length === 0) return { ok: false, reason: 'EMPTY_CART' };
  if (lines.length > MAX_LINES) return { ok: false, reason: 'TOO_MANY_LINES' };

  const priced: PricedLine[] = [];
  for (const line of lines) {
    if (
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_LINE_QUANTITY
    ) {
      return { ok: false, reason: 'INVALID_QUANTITY' };
    }
    if (!Number.isSafeInteger(line.unitPriceInPence) || line.unitPriceInPence < 1) {
      return { ok: false, reason: 'INVALID_PRICE' };
    }
    priced.push({
      unitPriceInPence: line.unitPriceInPence,
      quantity: line.quantity,
      lineTotalInPence: line.unitPriceInPence * line.quantity,
    });
  }

  const subtotalInPence = priced.reduce((sum, line) => sum + line.lineTotalInPence, 0);
  const isDelivery = rules.fulfilment === 'DELIVERY';

  if (isDelivery && subtotalInPence < rules.minimumOrderInPence) {
    return {
      ok: false,
      reason: 'BELOW_MINIMUM',
      minimumInPence: rules.minimumOrderInPence,
    };
  }

  const deliveryFeeInPence = isDelivery ? rules.deliveryFeeInPence : 0;
  const serviceFeeInPence = rules.serviceFeeInPence;
  const commissionInPence = commissionOf(subtotalInPence, rules.commissionBasisPoints);

  return {
    ok: true,
    lines: priced,
    totals: {
      subtotalInPence,
      deliveryFeeInPence,
      serviceFeeInPence,
      totalInPence: subtotalInPence + deliveryFeeInPence + serviceFeeInPence,
      commissionInPence,
      restaurantEarningsInPence: subtotalInPence - commissionInPence + deliveryFeeInPence,
    },
  };
}