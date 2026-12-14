import { normaliseAllergens } from '../common/allergens.js';
import {
  canOrderNow,
  type NotOrderableReason,
  type OpeningPeriod,
} from './opening-hours.js';
import {
  MAX_LINES,
  MAX_LINE_QUANTITY,
  calculateOrderTotals,
  type Fulfilment,
  type OrderTotals,
} from './order-money.js';
import { parseUkPostcode } from './uk-postcode.js';

// Works out whether an order can be placed, and what it would contain and cost. It is a plain
// function with no database, so every rule can be tested. The service fetches the data, calls this,
// and saves the result. The server ALWAYS decides names, prices and fees from current data.
// The browser only ever sends dish ids and quantities.

// An order nobody accepts within this many minutes is cancelled and refunded.
export const ORDER_RESPONSE_MINUTES = 10;

// The most a single order may cost, fees included: 500 pounds. Anything above it is refused with a
// clear message, so a typing mistake or a stolen account cannot create an absurd order.
export const MAX_ORDER_TOTAL_IN_PENCE = 50_000;

export interface BuilderRestaurant {
  status: string;
  ordersPaused: boolean;
  acceptsCollection: boolean;
  acceptsDelivery: boolean;
  deliveryFeeInPence: number;
  minimumOrderInPence: number;
  deliveryPostcodeAreas: readonly string[];
  prepTimeMinutes: number;
}

export interface BuilderDish {
  id: string;
  name: string;
  priceInPence: number;
  availability: 'AVAILABLE' | 'SOLD_OUT' | 'UNAVAILABLE';
  allergens: readonly string[];
  allergensConfirmedAt: Date | null;
}

export interface PlatformPricing {
  commissionBasisPoints: number;
  serviceFeeInPence: number;
}

export interface OrderRequest {
  fulfilment: Fulfilment;
  lines: ReadonlyArray<{ dishId: string; quantity: number }>;
  deliveryPostcode?: string | null;
}

export interface BuildOrderInput {
  restaurant: BuilderRestaurant;
  openingPeriods: readonly OpeningPeriod[];
  // ONLY the dishes that belong to this restaurant. A dish from anywhere else is simply not here,
  // so it looks exactly like a dish that does not exist.
  dishes: readonly BuilderDish[];
  platform: PlatformPricing;
  request: OrderRequest;
  now: Date;
}

export interface BuiltLine {
  menuItemId: string;
  name: string;
  unitPriceInPence: number;
  quantity: number;
  lineTotalInPence: number;
  allergens: string[];
  // True because a dish cannot be ordered until its allergens are confirmed.
  allergensProvided: true;
}

export interface BuiltOrder {
  fulfilment: Fulfilment;
  deliveryPostcode: string | null;
  lines: BuiltLine[];
  totals: OrderTotals;
  commissionBasisPoints: number;
  prepTimeMinutes: number;
}

export type BuildFailureCode =
  | 'RESTAURANT_UNAVAILABLE'
  | NotOrderableReason
  | 'EMPTY_CART'
  | 'TOO_MANY_LINES'
  | 'INVALID_QUANTITY'
  | 'DUPLICATE_DISH'
  | 'POSTCODE_REQUIRED'
  | 'POSTCODE_INVALID'
  | 'OUTSIDE_DELIVERY_AREA'
  | 'DISH_NOT_FOUND'
  | 'DISH_UNAVAILABLE'
  | 'DISH_SOLD_OUT'
  | 'ALLERGENS_NOT_CONFIRMED'
  | 'BELOW_MINIMUM'
  | 'ORDER_TOO_LARGE'
  | 'INVALID_PRICE';

export type BuildResult =
  | { ok: true; order: BuiltOrder }
  | {
      ok: false;
      code: BuildFailureCode;
      // Plain English that can be shown to the customer.
      message: string;
      dishId?: string;
      minimumInPence?: number;
    };

// 1500 becomes "£15.00". Only for whole, non-negative pence.
export function poundsText(pence: number): string {
  const pounds = Math.floor(pence / 100);
  const rest = String(pence % 100).padStart(2, '0');
  return `£${pounds}.${rest}`;
}

// When an unaccepted order expires, and when it is expected to be ready (counted from when it was placed).
export function orderDeadlines(placedAt: Date, prepTimeMinutes: number) {
  const later = (minutes: number) => new Date(placedAt.getTime() + minutes * 60_000);
  return {
    expiresAt: later(ORDER_RESPONSE_MINUTES),
    estimatedReadyAt: later(prepTimeMinutes),
  };
}

function orderabilityMessage(reason: NotOrderableReason, fulfilment: Fulfilment): string {
  switch (reason) {
    case 'PAUSED':
      return 'This restaurant has paused new orders for now. Please try again later.';
    case 'FULFILMENT_NOT_OFFERED':
      return fulfilment === 'DELIVERY'
        ? 'This restaurant does not offer delivery.'
        : 'This restaurant does not offer collection.';
    case 'NO_HOURS_SET':
      return 'This restaurant has not set its opening hours yet, so it cannot take orders.';
    case 'CLOSED':
      return 'This restaurant is closed right now.';
  }
}

export function buildOrder(input: BuildOrderInput): BuildResult {
  const { restaurant, openingPeriods, dishes, platform, request, now } = input;

  const fail = (
    code: BuildFailureCode,
    message: string,
    extra: { dishId?: string; minimumInPence?: number } = {},
  ): BuildResult => ({ ok: false, code, message, ...extra });

  // 1. The restaurant must be approved. Every other state looks the same to a customer.
  if (restaurant.status !== 'APPROVED') {
    return fail('RESTAURANT_UNAVAILABLE', 'This restaurant is not taking orders.');
  }

  // 2. It must be able to take this kind of order right now.
  const open = canOrderNow({
    ordersPaused: restaurant.ordersPaused,
    acceptsCollection: restaurant.acceptsCollection,
    acceptsDelivery: restaurant.acceptsDelivery,
    fulfilment: request.fulfilment,
    periods: openingPeriods,
    now,
  });
  if (!open.ok) {
    return fail(open.reason, orderabilityMessage(open.reason, request.fulfilment));
  }

  // 3. The cart itself must make sense.
  if (request.lines.length === 0) {
    return fail('EMPTY_CART', 'Your cart is empty.');
  }
  if (request.lines.length > MAX_LINES) {
    return fail('TOO_MANY_LINES', `You can order at most ${MAX_LINES} different dishes at once.`);
  }
  const seen = new Set<string>();
  for (const line of request.lines) {
    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_LINE_QUANTITY
    ) {
      return fail('INVALID_QUANTITY', `Choose between 1 and ${MAX_LINE_QUANTITY} of each dish.`);
    }
    if (seen.has(line.dishId)) {
      return fail(
        'DUPLICATE_DISH',
        'Each dish can only appear once in your cart. Change its quantity instead.',
        { dishId: line.dishId },
      );
    }
    seen.add(line.dishId);
  }

  // 4. Delivery needs a UK postcode inside the restaurant's delivery area.
  let deliveryPostcode: string | null = null;
  if (request.fulfilment === 'DELIVERY') {
    const raw = request.deliveryPostcode?.trim() ?? '';
    if (raw === '') {
      return fail('POSTCODE_REQUIRED', 'Enter your postcode so we can check this restaurant delivers to you.');
    }
    const parsed = parseUkPostcode(raw);
    if (!parsed) {
      return fail('POSTCODE_INVALID', 'Enter a full UK postcode, like M1 1AA.');
    }
    if (!restaurant.deliveryPostcodeAreas.includes(parsed.outward)) {
      return fail('OUTSIDE_DELIVERY_AREA', 'This restaurant does not deliver to your postcode.');
    }
    deliveryPostcode = parsed.formatted;
  }

  // 5. Every dish must exist in THIS restaurant and be orderable now.
  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const chosen: Array<{ dish: BuilderDish; quantity: number }> = [];
  for (const line of request.lines) {
    const dish = byId.get(line.dishId);
    if (!dish) {
      return fail(
        'DISH_NOT_FOUND',
        'One of the dishes in your cart could not be found. Please refresh the menu and try again.',
        { dishId: line.dishId },
      );
    }
    if (dish.availability === 'UNAVAILABLE') {
      return fail('DISH_UNAVAILABLE', `${dish.name} is no longer available.`, { dishId: dish.id });
    }
    if (dish.availability === 'SOLD_OUT') {
      return fail('DISH_SOLD_OUT', `${dish.name} is sold out.`, { dishId: dish.id });
    }
    if (dish.allergensConfirmedAt === null) {
      return fail(
        'ALLERGENS_NOT_CONFIRMED',
        `${dish.name} cannot be ordered yet because the restaurant has not confirmed its allergen information.`,
        { dishId: dish.id },
      );
    }
    chosen.push({ dish, quantity: line.quantity });
  }

  // 6. The money. Prices come from the dishes, never from the request.
  const priced = calculateOrderTotals(
    chosen.map(({ dish, quantity }) => ({ unitPriceInPence: dish.priceInPence, quantity })),
    {
      fulfilment: request.fulfilment,
      deliveryFeeInPence: restaurant.deliveryFeeInPence,
      minimumOrderInPence: restaurant.minimumOrderInPence,
      commissionBasisPoints: platform.commissionBasisPoints,
      serviceFeeInPence: platform.serviceFeeInPence,
    },
  );
  if (!priced.ok) {
    if (priced.reason === 'BELOW_MINIMUM') {
      const minimum = priced.minimumInPence ?? restaurant.minimumOrderInPence;
      return fail('BELOW_MINIMUM', `The minimum order for delivery is ${poundsText(minimum)}.`, {
        minimumInPence: minimum,
      });
    }
 
    return fail(priced.reason, 'We could not price this order. Please refresh the menu and try again.');
  }

  if (priced.totals.totalInPence > MAX_ORDER_TOTAL_IN_PENCE) {
    return fail(
      'ORDER_TOO_LARGE',
      `The maximum order is ${poundsText(MAX_ORDER_TOTAL_IN_PENCE)}. Please remove something from your cart.`,
    );
  }

  return {
    ok: true,
    order: {
      fulfilment: request.fulfilment,
      deliveryPostcode,
      lines: chosen.map(({ dish, quantity }, index) => ({
        menuItemId: dish.id,
        name: dish.name,
        unitPriceInPence: dish.priceInPence,
        quantity,
        lineTotalInPence: priced.lines[index].lineTotalInPence,
        allergens: normaliseAllergens(dish.allergens),
        allergensProvided: true,
      })),
      totals: priced.totals,
      commissionBasisPoints: platform.commissionBasisPoints,
      prepTimeMinutes: restaurant.prepTimeMinutes,
    },
  };
}