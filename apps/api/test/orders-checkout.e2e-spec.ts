import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { COMMISSION_POLICY_VERSION } from './../src/payments/money.js';
import {
  PAYMENT_PROVIDER,
  type CheckoutRequest,
  type PaymentProvider,
} from './../src/payments/payment-provider.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Hosted checkout (the Stripe way): the customer pays on a provider page, and only a verified
// webhook can place the order. This file proves the order side of that.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const RESTAURANT_ID = randomUUID();
const DISH_ID = randomUUID();

let orders: Row[] = [];
let paymentRows: Row[] = [];
let restaurant: Row = {};
let checkoutCalls: CheckoutRequest[] = [];
let checkoutWorks = true;
let chargeCalls = 0;
let checkoutState: 'open' | 'paid' | 'expired' = 'open';

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && 'in' in value
      ? (value.in as unknown[]).includes(row[key])
      : row[key] === value,
  );

const provider: PaymentProvider = {
  name: 'stripe',
  mode: 'redirect',
  requiresPayoutReadyRestaurant: true,
  charge: async () => {
    chargeCalls += 1;
    return { ok: false, reason: 'UNAVAILABLE', message: 'not used' };
  },
  refund: async () => ({ ok: true, refundReference: 're_1' }),
  findCheckout: async (sessionId) =>
    checkoutState === 'open'
      ? {
          state: 'open',
          url: `https://checkout.stripe.test/${sessionId.slice(3)}`,
        }
      : { state: checkoutState },
  createCheckout: async (input) => {
    checkoutCalls.push(input);
    return checkoutWorks
      ? {
          ok: true,
          sessionId: `cs_${input.orderId}`,
          url: `https://checkout.stripe.test/${input.orderId}`,
        }
      : { ok: false, reason: 'UNAVAILABLE', message: 'Stripe is down' };
  },
};

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) =>
      hashToken('token-a') === where.tokenHash
        ? {
            id: 's1',
            expiresAt: new Date(Date.now() + 3_600_000),
            lastUsedAt: new Date(),
            user: {
              id: 'user-a',
              status: 'ACTIVE',
              roles: [{ role: 'CUSTOMER' }],
            },
          }
        : null,
    update: async () => ({}),
  },
  user: {
    findUnique: async () => ({
      firstName: 'Ada',
      lastName: 'Test',
      phone: '07700 900123',
      email: 'ada@example.com',
    }),
  },
  restaurant: {
    findUnique: async ({ where }: { where: Row }) =>
      where.id === RESTAURANT_ID ? { ...restaurant } : null,
  },
  restaurantOpeningHours: {
    findMany: async () =>
      [0, 1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        weekday,
        opensAtMinute: 0,
        closesAtMinute: 1440,
      })),
  },
  menuItem: {
    findMany: async () => [
      {
        id: DISH_ID,
        name: 'Jollof rice',
        priceInPence: 900,
        availability: 'AVAILABLE',
        allergens: [],
        allergensConfirmedAt: new Date(),
      },
    ],
  },
  platformSettings: { findUnique: async () => null },
  order: {
    create: async ({ data }: { data: Row }) => {
      if (
        orders.some(
          (o) =>
            o.customerId === data.customerId &&
            o.checkoutKey === data.checkoutKey,
        )
      ) {
        throw Object.assign(new Error('duplicate'), { code: 'P2002' });
      }
      const row = {
        ...data,
        id: randomUUID(),
        createdAt: new Date(),
        statusReason: null,
        completedAt: null,
        placedAt: null,
        estimatedReadyAt: null,
        items: data.items.create.map((item: Row) => ({
          ...item,
          id: randomUUID(),
        })),
      };
      orders.push(row);
      return row;
    },
    findFirst: async ({ where }: { where: Row }) => {
      const found = orders.find((r) => matches(r, where));
      return found ? { ...found } : null;
    },
    findMany: async ({ where }: { where: Row }) =>
      orders.filter((r) => matches(r, where)),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter((r) => matches(r, where));
      found.forEach((r) => Object.assign(r, data));
      return { count: found.length };
    },
  },
  payment: {
    findFirst: async ({ where }: { where: Row }) =>
      paymentRows.filter((r) => matches(r, where)).at(-1) ?? null,
    create: async ({ data }: { data: Row }) => {
      if (
        paymentRows.some(
          (p) => p.stripeCheckoutSessionId === data.stripeCheckoutSessionId,
        )
      ) {
        throw Object.assign(new Error('duplicate'), { code: 'P2002' });
      }
      paymentRows.push({ status: 'PENDING', ...data });
      return data;
    },
  },
  auditLog: { create: async ({ data }: { data: Row }) => data },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
    work(prismaMock),
};

describe('Orders with a hosted checkout (e2e)', () => {
  let app: INestApplication<App>;

  const send = (path: string, data: Row) =>
    request(app.getHttpServer())
      .post(path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=token-a`)
      .send(data);
  const body = (extra: Row = {}) => ({
    restaurantId: RESTAURANT_ID,
    checkoutKey: randomUUID(),
    fulfilment: 'COLLECTION',
    lines: [{ dishId: DISH_ID, quantity: 2 }],
    ...extra,
  });

  beforeEach(async () => {
    orders = [];
    paymentRows = [];
    checkoutCalls = [];
    checkoutWorks = true;
    chargeCalls = 0;
    checkoutState = 'open';
    restaurant = {
      id: RESTAURANT_ID,
      name: 'Mama Put',
      status: 'APPROVED',
      ordersPaused: false,
      acceptsCollection: true,
      acceptsDelivery: true,
      deliveryFeeInPence: 250,
      minimumOrderInPence: 0,
      deliveryPostcodeAreas: ['M1'],
      prepTimeMinutes: 20,
      commissionBasisPoints: null,
      currency: 'GBP',
      stripeConnectedAccountId: 'acct_ready_1',
      stripeAccountStatus: 'ACTIVE',
      commissionPolicyVersion: COMMISSION_POLICY_VERSION,
      commissionAcceptedBasisPoints: 1000,
    };
    Logger.overrideLogger(false);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue(provider)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('creates the checkout for the server-worked-out total, and does not place the order', async () => {
    const res = await send('/orders', body()).expect(201);
    expect(res.body).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
      totals: { totalInPence: 1800 },
    });
    expect(res.body.checkoutUrl).toBe(
      `https://checkout.stripe.test/${orders[0].id}`,
    );
    expect(checkoutCalls).toHaveLength(1);
    expect(checkoutCalls[0]).toMatchObject({
      orderId: orders[0].id,
      amountInPence: 1800,
      currency: 'GBP',
      customerEmail: 'ada@example.com',
      idempotencyKey: `checkout-${orders[0].id}`,
    });
    // Nothing was charged here, and nothing says the order is paid.
    expect(chargeCalls).toBe(0);
    expect(orders[0].placedAt).toBeNull();
    expect(paymentRows).toEqual([
      expect.objectContaining({
        orderId: orders[0].id,
        status: 'PENDING',
        amountInPence: 1800,
      }),
    ]);
  });

  it('ignores a "paid" status or an amount sent by the browser', async () => {
    await send(
      '/orders',
      body({ status: 'PLACED', paymentStatus: 'PAID' }),
    ).expect(400);
    await send('/orders', body({ totalInPence: 1 })).expect(400);
    expect(orders).toHaveLength(0);
  });

  it('gives the same checkout, and no second order, when the same attempt is sent again', async () => {
    const data = body();
    const first = await send('/orders', data).expect(201);
    const second = await send('/orders', data).expect(201);
    expect(second.body.checkoutUrl).toBe(first.body.checkoutUrl);
    expect(orders).toHaveLength(1);
    expect(paymentRows).toHaveLength(1);
    expect(checkoutCalls).toHaveLength(1);
  });

  it('keeps the order waiting when Stripe cannot start the checkout', async () => {
    checkoutWorks = false;
    const res = await send('/orders', body()).expect(503);
    expect(res.body.error).toBe('PAYMENT_UNAVAILABLE');
    expect(orders[0]).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    });
  });

  it('refuses a restaurant that is not ready to be paid, or has not agreed the commission', async () => {
    restaurant.stripeAccountStatus = 'PENDING';
    expect((await send('/orders', body()).expect(404)).body.error).toBe(
      'RESTAURANT_UNAVAILABLE',
    );
    restaurant.stripeAccountStatus = 'ACTIVE';
    restaurant.stripeConnectedAccountId = null;
    await send('/orders', body()).expect(404);
    restaurant.stripeConnectedAccountId = 'acct_ready_1';
    restaurant.commissionPolicyVersion = null;
    await send('/orders', body()).expect(404);
    restaurant.commissionPolicyVersion = COMMISSION_POLICY_VERSION;
    restaurant.commissionBasisPoints = 800; // a new rate nobody has agreed to
    await send('/orders', body()).expect(404);
    expect(orders).toHaveLength(0);
    expect(checkoutCalls).toHaveLength(0);
  });

  it('tells the website to send the customer to a payment page', async () => {
    const res = await send('/orders/quote', {
      restaurantId: RESTAURANT_ID,
      fulfilment: 'COLLECTION',
      lines: [{ dishId: DISH_ID, quantity: 2 }],
    }).expect(200);
    expect(res.body.paymentMode).toBe('redirect');
  });

  it('never creates a checkout for a different amount than the saved order', async () => {
    await send(
      '/orders',
      body({
        fulfilment: 'DELIVERY',
        deliveryAddressLine: '1 High St',
        deliveryPostcode: 'M1 1AE',
      }),
    ).expect(201);
    expect(checkoutCalls[0]?.amountInPence).toBe(orders[0].totalInPence);
    expect(orders[0].totalInPence).toBe(1800 + 250);
  });

  describe('resuming payment', () => {
    it('sends the customer back to the same checkout for an unpaid order', async () => {
      const placed = await send('/orders', body()).expect(201);
      const resumed = await send(
        `/orders/${placed.body.reference}/resume-payment`,
        {},
      ).expect(200);
      expect(resumed.body.checkoutUrl).toBe(placed.body.checkoutUrl);
      expect(orders).toHaveLength(1);
      expect(paymentRows).toHaveLength(1);
      // Made once, then read back.
      expect(checkoutCalls).toHaveLength(1);
    });

    it.each([
      ['paid', 'PAYMENT_CONFIRMING'],
      ['expired', 'PAYMENT_WINDOW_CLOSED'],
    ] as const)('makes no new checkout once it is %s', async (state, error) => {
      const placed = await send('/orders', body()).expect(201);
      checkoutState = state;
      const res = await send(
        `/orders/${placed.body.reference}/resume-payment`,
        {},
      ).expect(409);
      expect(res.body.error).toBe(error);
      expect(checkoutCalls).toHaveLength(1);
    });

    it('refuses once the 30 minute payment window is nearly over', async () => {
      const placed = await send('/orders', body()).expect(201);
      orders[0].createdAt = new Date(Date.now() - 26 * 60_000);
      const res = await send(
        `/orders/${placed.body.reference}/resume-payment`,
        {},
      ).expect(409);
      expect(res.body.error).toBe('PAYMENT_WINDOW_CLOSED');
      expect(checkoutCalls).toHaveLength(1);
    });

    it('refuses an order that is already paid, and an unknown order', async () => {
      const placed = await send('/orders', body()).expect(201);
      orders[0].status = 'PLACED';
      await send(`/orders/${placed.body.reference}/resume-payment`, {}).expect(
        409,
      );
      await send('/orders/SF-ZZZZZZZZ/resume-payment', {}).expect(404);
      expect(checkoutCalls).toHaveLength(1);
    });
  });
});
