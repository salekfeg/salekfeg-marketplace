import {
  MAX_ORDER_TOTAL_IN_PENCE,
  buildOrder,
  type BuildResult,
  type BuilderDish,
  type BuilderRestaurant,
  type OrderRequest,
  type PlatformPricing,
} from './order-builder.js';

// 2026-12-07 is a Monday and in winter the UK matches UTC. Lunch is 11:00 to 14:00 UK time.
const MONDAY_NOON = new Date('2026-12-07T12:00:00Z');
const hours = [{ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 }];

const restaurant: BuilderRestaurant = {
  status: 'APPROVED',
  ordersPaused: false,
  acceptsCollection: true,
  acceptsDelivery: true,
  deliveryFeeInPence: 300,
  minimumOrderInPence: 0,
  deliveryPostcodeAreas: ['M1'],
  prepTimeMinutes: 20,
};

const delivery: Partial<OrderRequest> = { fulfilment: 'DELIVERY', deliveryPostcode: 'M1 1AA' };

function orderOf(
  priceInPence: number,
  quantity: number,
  over: { request?: Partial<OrderRequest>; platform?: Partial<PlatformPricing> } = {},
): BuildResult {
  const dish: BuilderDish = {
    id: 'd1',
    name: 'Feast',
    priceInPence,
    availability: 'AVAILABLE',
    allergens: [],
    allergensConfirmedAt: new Date('2026-12-01T10:00:00Z'),
  };
  return buildOrder({
    restaurant,
    openingPeriods: hours,
    dishes: [dish],
    platform: { commissionBasisPoints: 0, serviceFeeInPence: 0, ...over.platform },
    request: {
      fulfilment: 'COLLECTION',
      lines: [{ dishId: 'd1', quantity }],
      deliveryPostcode: null,
      ...over.request,
    },
    now: MONDAY_NOON,
  });
}

describe('the maximum order total', () => {
  it('is 500 pounds, written in pence', () => {
    expect(MAX_ORDER_TOTAL_IN_PENCE).toBe(50_000);
  });

  it('accepts an order of exactly 500 pounds', () => {
    expect(orderOf(5000, 10).ok).toBe(true);
  });

  it('refuses an order one penny over, and says what the maximum is', () => {
    const result = orderOf(50_001, 1);

    expect(result).toMatchObject({ ok: false, code: 'ORDER_TOO_LARGE' });
    expect(result.ok === false && result.message).toContain('£500.00');
  });

  it('counts the delivery fee towards the limit', () => {
    // 49,800 of food plus a 300 delivery fee is 50,100.
    expect(orderOf(4980, 10, { request: delivery })).toMatchObject({
      ok: false,
      code: 'ORDER_TOO_LARGE',
    });
  });

  it('accepts a delivery order that lands exactly on the limit', () => {
    // 49,700 of food plus a 300 delivery fee is exactly 50,000.
    expect(orderOf(4970, 10, { request: delivery }).ok).toBe(true);
  });

  it('counts the service fee towards the limit', () => {
    // 49,950 of food plus a 100 service fee is 50,050.
    expect(orderOf(9990, 5, { platform: { serviceFeeInPence: 100 } })).toMatchObject({
      ok: false,
      code: 'ORDER_TOO_LARGE',
    });
  });

  it('refuses the largest order the dish rules allow', () => {
    expect(orderOf(1_000_000, 20)).toMatchObject({ ok: false, code: 'ORDER_TOO_LARGE' });
  });
});