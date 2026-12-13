import type { OpeningPeriod } from './opening-hours.js';
import { MAX_LINES } from './order-money.js';
import {
  ORDER_RESPONSE_MINUTES,
  buildOrder,
  orderDeadlines,
  poundsText,
  type BuildResult,
  type BuilderDish,
  type BuilderRestaurant,
  type OrderRequest,
  type PlatformPricing,
} from './order-builder.js';

// 2026-12-07 is a Monday and in winter the UK matches UTC. Lunch is 11:00 to 14:00 UK time.
const MONDAY_NOON = new Date('2026-12-07T12:00:00Z');
const SUNDAY_NOON = new Date('2026-12-06T12:00:00Z');
const hours: OpeningPeriod[] = [{ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 }];
const confirmed = new Date('2026-12-01T10:00:00Z');

const baseRestaurant: BuilderRestaurant = {
  status: 'APPROVED',
  ordersPaused: false,
  acceptsCollection: true,
  acceptsDelivery: true,
  deliveryFeeInPence: 300,
  minimumOrderInPence: 1500,
  deliveryPostcodeAreas: ['M1', 'M2'],
  prepTimeMinutes: 25,
};
const basePlatform: PlatformPricing = { commissionBasisPoints: 0, serviceFeeInPence: 0 };

const dish = (id: string, overrides: Partial<BuilderDish> = {}): BuilderDish => ({
  id,
  name: `Dish ${id}`,
  priceInPence: 850,
  availability: 'AVAILABLE',
  allergens: [],
  allergensConfirmedAt: confirmed,
  ...overrides,
});

const dishes: BuilderDish[] = [
  dish('d1', { name: 'Jollof rice', priceInPence: 850, allergens: ['SESAME', 'MILK'] }),
  dish('d2', { name: 'Plain rice', priceInPence: 300 }),
  dish('d3', { name: 'Satay', priceInPence: 600, allergens: ['PEANUTS'] }),
  dish('d4', { name: 'Gai', priceInPence: 700, availability: 'UNAVAILABLE' }),
  dish('d5', { name: 'Moi moi', priceInPence: 400, availability: 'SOLD_OUT' }),
  dish('d6', { name: 'Egusi soup', priceInPence: 700, allergensConfirmedAt: null }),
];

function build(
  over: {
    restaurant?: Partial<BuilderRestaurant>;
    periods?: OpeningPeriod[];
    dishes?: BuilderDish[];
    platform?: Partial<PlatformPricing>;
    request?: Partial<OrderRequest>;
    now?: Date;
  } = {},
): BuildResult {
  return buildOrder({
    restaurant: { ...baseRestaurant, ...over.restaurant },
    openingPeriods: over.periods ?? hours,
    dishes: over.dishes ?? dishes,
    platform: { ...basePlatform, ...over.platform },
    request: {
      fulfilment: 'COLLECTION',
      lines: [{ dishId: 'd1', quantity: 2 }],
      deliveryPostcode: null,
      ...over.request,
    },
    now: over.now ?? MONDAY_NOON,
  });
}

function built(result: BuildResult) {
  if (!result.ok) throw new Error(`expected an order, got ${result.code}: ${result.message}`);
  return result.order;
}

function refused(result: BuildResult) {
  if (result.ok) throw new Error('expected a refusal, but an order was built');
  return result;
}

describe('buildOrder: a good order', () => {
  it('builds a collection order from the current dishes and prices', () => {
    const order = built(
      build({
        request: {
          lines: [
            { dishId: 'd1', quantity: 2 },
            { dishId: 'd3', quantity: 1 },
          ],
        },
      }),
    );

    expect(order.lines).toEqual([
      {
        menuItemId: 'd1',
        name: 'Jollof rice',
        unitPriceInPence: 850,
        quantity: 2,
        lineTotalInPence: 1700,
        allergens: ['MILK', 'SESAME'],
        allergensProvided: true,
      },
      {
        menuItemId: 'd3',
        name: 'Satay',
        unitPriceInPence: 600,
        quantity: 1,
        lineTotalInPence: 600,
        allergens: ['PEANUTS'],
        allergensProvided: true,
      },
    ]);
    expect(order.totals).toMatchObject({
      subtotalInPence: 2300,
      deliveryFeeInPence: 0,
      serviceFeeInPence: 0,
      totalInPence: 2300,
    });
    expect(order.fulfilment).toBe('COLLECTION');
  });

  it('keeps the lines in the order of the cart', () => {
    const order = built(
      build({
        request: {
          lines: [
            { dishId: 'd3', quantity: 1 },
            { dishId: 'd2', quantity: 1 },
            { dishId: 'd1', quantity: 1 },
          ],
        },
      }),
    );

    expect(order.lines.map((line) => line.menuItemId)).toEqual(['d3', 'd2', 'd1']);
  });

  it('ignores a delivery postcode on a collection order', () => {
    const order = built(build({ request: { deliveryPostcode: 'M1 1AA' } }));

    expect(order.deliveryPostcode).toBeNull();
  });

  it('builds a delivery order: cleans the postcode and adds the delivery fee', () => {
    const order = built(
      build({ request: { fulfilment: 'DELIVERY', deliveryPostcode: 'm1 1aa' } }),
    );

    expect(order.deliveryPostcode).toBe('M1 1AA');
    expect(order.totals).toMatchObject({
      subtotalInPence: 1700,
      deliveryFeeInPence: 300,
      totalInPence: 2000,
    });
  });

  it('works for a restaurant that offers delivery only', () => {
    const order = built(
      build({
        restaurant: { acceptsCollection: false, acceptsDelivery: true },
        request: { fulfilment: 'DELIVERY', deliveryPostcode: 'M2 4XX' },
      }),
    );

    expect(order.deliveryPostcode).toBe('M2 4XX');
  });

  it('uses the platform commission and service fee, and records the commission rate', () => {
    const order = built(
      build({ platform: { commissionBasisPoints: 1000, serviceFeeInPence: 50 } }),
    );

    expect(order.totals).toMatchObject({
      subtotalInPence: 1700,
      commissionInPence: 170,
      serviceFeeInPence: 50,
      totalInPence: 1750,
    });
    expect(order.commissionBasisPoints).toBe(1000);
  });

  it("carries the restaurant's prep time", () => {
    expect(built(build()).prepTimeMinutes).toBe(25);
  });

  it('does not apply the delivery minimum to collection', () => {
    const order = built(build({ request: { lines: [{ dishId: 'd2', quantity: 1 }] } }));

    expect(order.totals.subtotalInPence).toBe(300);
  });
});

describe('buildOrder: refusals', () => {
  it.each(['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED'])(
    'refuses a restaurant that is %s',
    (status) => {
      expect(refused(build({ restaurant: { status } })).code).toBe('RESTAURANT_UNAVAILABLE');
    },
  );

  it('refuses while orders are paused', () => {
    expect(refused(build({ restaurant: { ordersPaused: true } })).code).toBe('PAUSED');
  });

  it('refuses collection when it is not offered', () => {
    const result = refused(build({ restaurant: { acceptsCollection: false } }));

    expect(result.code).toBe('FULFILMENT_NOT_OFFERED');
    expect(result.message).toContain('collection');
  });

  it('refuses delivery when it is not offered', () => {
    const result = refused(
      build({
        restaurant: { acceptsDelivery: false },
        request: { fulfilment: 'DELIVERY', deliveryPostcode: 'M1 1AA' },
      }),
    );

    expect(result.code).toBe('FULFILMENT_NOT_OFFERED');
    expect(result.message).toContain('delivery');
  });

  it('refuses when no opening hours are set', () => {
    expect(refused(build({ periods: [] })).code).toBe('NO_HOURS_SET');
  });

  it('refuses when the restaurant is closed', () => {
    expect(refused(build({ now: SUNDAY_NOON })).code).toBe('CLOSED');
  });

  it('refuses an empty cart', () => {
    expect(refused(build({ request: { lines: [] } })).code).toBe('EMPTY_CART');
  });

  it('refuses more than 30 lines', () => {
    const lines = Array.from({ length: MAX_LINES + 1 }, (_, index) => ({
      dishId: `x${index}`,
      quantity: 1,
    }));

    expect(refused(build({ request: { lines } })).code).toBe('TOO_MANY_LINES');
  });

  it.each([[0], [-1], [21], [1.5], [Number.NaN]])('refuses the quantity %s', (quantity) => {
    expect(refused(build({ request: { lines: [{ dishId: 'd1', quantity }] } })).code).toBe(
      'INVALID_QUANTITY',
    );
  });

  it('refuses the same dish twice', () => {
    const result = refused(
      build({
        request: {
          lines: [
            { dishId: 'd1', quantity: 1 },
            { dishId: 'd1', quantity: 2 },
          ],
        },
      }),
    );

    expect(result.code).toBe('DUPLICATE_DISH');
    expect(result.dishId).toBe('d1');
  });

  it('refuses a dish that is not in this restaurant, without naming anything', () => {
    const result = refused(build({ request: { lines: [{ dishId: 'nope', quantity: 1 }] } }));

    expect(result).toMatchObject({ code: 'DISH_NOT_FOUND', dishId: 'nope' });
    expect(result.message).not.toContain('Jollof');
  });

  it('refuses a hidden dish', () => {
    const result = refused(build({ request: { lines: [{ dishId: 'd4', quantity: 1 }] } }));

    expect(result.code).toBe('DISH_UNAVAILABLE');
    expect(result.message).toBe('Gai is no longer available.');
  });

  it('refuses a sold-out dish', () => {
    const result = refused(build({ request: { lines: [{ dishId: 'd5', quantity: 1 }] } }));

    expect(result.code).toBe('DISH_SOLD_OUT');
    expect(result.message).toBe('Moi moi is sold out.');
  });

  it('refuses a dish whose allergens are not confirmed', () => {
    const result = refused(build({ request: { lines: [{ dishId: 'd6', quantity: 1 }] } }));

    expect(result.code).toBe('ALLERGENS_NOT_CONFIRMED');
    expect(result.dishId).toBe('d6');
    expect(result.message).toContain('Egusi soup');
    expect(result.message).toContain('allergen');
  });

  it.each([[null], [undefined], [''], ['   ']])(
    'refuses a delivery order with the postcode %j missing',
    (deliveryPostcode) => {
      expect(
        refused(build({ request: { fulfilment: 'DELIVERY', deliveryPostcode } })).code,
      ).toBe('POSTCODE_REQUIRED');
    },
  );

  it.each([['M1'], ['hello'], ['M1 1AAA']])(
    'refuses the delivery postcode "%s" because it is not a full UK postcode',
    (deliveryPostcode) => {
      expect(
        refused(build({ request: { fulfilment: 'DELIVERY', deliveryPostcode } })).code,
      ).toBe('POSTCODE_INVALID');
    },
  );

  it.each([['M14 1AA'], ['SW1A 1AA']])(
    'refuses the delivery postcode "%s" because it is outside the area',
    (deliveryPostcode) => {
      expect(
        refused(build({ request: { fulfilment: 'DELIVERY', deliveryPostcode } })).code,
      ).toBe('OUTSIDE_DELIVERY_AREA');
    },
  );

  it('refuses a delivery order below the minimum, and says what the minimum is', () => {
    const result = refused(
      build({
        request: {
          fulfilment: 'DELIVERY',
          deliveryPostcode: 'M1 1AA',
          lines: [{ dishId: 'd1', quantity: 1 }],
        },
      }),
    );

    expect(result).toMatchObject({ code: 'BELOW_MINIMUM', minimumInPence: 1500 });
    expect(result.message).toContain('£15.00');
  });
});

describe('buildOrder: which problem is reported first', () => {
  it('reports a pause before anything else', () => {
    const result = refused(
      build({
        restaurant: { ordersPaused: true },
        request: { fulfilment: 'DELIVERY', lines: [], deliveryPostcode: null },
      }),
    );

    expect(result.code).toBe('PAUSED');
  });

  it('reports a closed restaurant before an empty cart', () => {
    expect(refused(build({ now: SUNDAY_NOON, request: { lines: [] } })).code).toBe('CLOSED');
  });

  it('reports an empty cart before a missing postcode', () => {
    expect(
      refused(build({ request: { fulfilment: 'DELIVERY', lines: [], deliveryPostcode: null } }))
        .code,
    ).toBe('EMPTY_CART');
  });

  it('reports a postcode problem before a dish problem', () => {
    expect(
      refused(
        build({
          request: {
            fulfilment: 'DELIVERY',
            deliveryPostcode: null,
            lines: [{ dishId: 'nope', quantity: 1 }],
          },
        }),
      ).code,
    ).toBe('POSTCODE_REQUIRED');
  });

  it('reports "sold out" before "allergens not confirmed" for the same dish', () => {
    const both = dish('d7', { name: 'Both', availability: 'SOLD_OUT', allergensConfirmedAt: null });

    expect(
      refused(build({ dishes: [both], request: { lines: [{ dishId: 'd7', quantity: 1 }] } })).code,
    ).toBe('DISH_SOLD_OUT');
  });
});

describe('poundsText', () => {
  it.each([
    [0, '£0.00'],
    [5, '£0.05'],
    [850, '£8.50'],
    [1500, '£15.00'],
    [100_000, '£1000.00'],
  ])('writes %i pence as %s', (pence, text) => {
    expect(poundsText(pence)).toBe(text);
  });
});

describe('orderDeadlines', () => {
  const placed = new Date('2026-12-07T12:00:00.000Z');

  it('gives the order 10 minutes to be accepted', () => {
    expect(ORDER_RESPONSE_MINUTES).toBe(10);
    expect(orderDeadlines(placed, 25).expiresAt.toISOString()).toBe('2026-12-07T12:10:00.000Z');
  });

  it('works out the estimated ready time from the prep time', () => {
    expect(orderDeadlines(placed, 25).estimatedReadyAt.toISOString()).toBe(
      '2026-12-07T12:25:00.000Z',
    );
  });

  it('leaves the date it was given untouched', () => {
    orderDeadlines(placed, 25);

    expect(placed.toISOString()).toBe('2026-12-07T12:00:00.000Z');
  });
});