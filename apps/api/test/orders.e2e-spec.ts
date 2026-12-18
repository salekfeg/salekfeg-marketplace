import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { PAYMENT_PROVIDER } from './../src/payments/payment-provider.js';
import { SimulatedPaymentProvider } from './../src/payments/simulated-payment.provider.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// No real database: PrismaService is an in-memory store that can roll a transaction back.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const RESTAURANT_ID = randomUUID();
const DISH_ID = randomUUID();

let orders: Row[] = [];
let audits: Row[] = [];
let phone: string | null = '07700 900123';
let failNextAudit = false;
let payments = new SimulatedPaymentProvider();

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && 'in' in value
      ? (value.in as unknown[]).includes(row[key])
      : row[key] === value,
  );

const restaurant: Row = {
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
};

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const token = ['token-a', 'token-b'].find(
        (t) => hashToken(t) === where.tokenHash,
      );
      return token
        ? {
            id: `session-${token}`,
            expiresAt: new Date(Date.now() + 3_600_000),
            lastUsedAt: new Date(),
            user: {
              id: `user-${token.slice(-1)}`,
              email: 'x@example.com',
              firstName: 'Ada',
              lastName: 'Test',
              status: 'ACTIVE',
              roles: [{ role: 'CUSTOMER' }],
            },
          }
        : null;
    },
    update: async () => ({}),
  },
  user: {
    findUnique: async () => ({ firstName: 'Ada', lastName: 'Test', phone }),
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
      // Behaves like the database's unique index.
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
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
    findFirst: async ({ where }: { where: Row }) =>
      orders.find((r) => matches(r, where)) ?? null,
    findMany: async ({ where }: { where: Row }) =>
      orders.filter((r) => matches(r, where)),
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      if (failNextAudit) {
        failNextAudit = false;
        throw new Error('database down');
      }
      audits.push(data);
      return data;
    },
  },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const before = orders.map((row) => ({ ...row }));
    try {
      return await work(prismaMock);
    } catch (error) {
      orders = before;
      throw error;
    }
  },
};

describe('Orders (e2e)', () => {
  let app: INestApplication<App>;

  const body = (extra: Row = {}) => ({
    restaurantId: RESTAURANT_ID,
    checkoutKey: randomUUID(),
    fulfilment: 'COLLECTION',
    lines: [{ dishId: DISH_ID, quantity: 2 }],
    paymentToken: 'sim_success',
    ...extra,
  });
  const post = (data: Row, token = 'token-a') =>
    request(app.getHttpServer())
      .post('/orders')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`)
      .send(data);
  const get = (path: string, token = 'token-a') =>
    request(app.getHttpServer())
      .get(path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);

  // A fresh app each time, so the rate limit counters start again.
  beforeEach(async () => {
    orders = [];
    audits = [];
    phone = '07700 900123';
    failNextAudit = false;
    payments = new SimulatedPaymentProvider();
    Logger.overrideLogger(false);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue(payments)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('refuses every endpoint when nobody is logged in', async () => {
    const server = app.getHttpServer();
    await request(server).post('/orders').send(body()).expect(401);
    await request(server).get('/orders').expect(401);
    await request(server).get('/orders/SF-AAAAAAAA').expect(401);
    expect(orders).toHaveLength(0);
  });

  it('places a paid order using server prices', async () => {
    const res = await post(body()).expect(201);
    expect(res.body).toMatchObject({
      status: 'PLACED',
      paymentStatus: 'PAID',
      totals: { totalInPence: 1800 },
      delivery: null,
    });
    expect(orders[0].expiresAt.getTime() - orders[0].placedAt.getTime()).toBe(
      600_000,
    );
    expect(audits.map((a) => a.action)).toEqual(['order.placed']);
  });

  it('refuses a price sent by the browser', async () => {
    await post(body({ totalInPence: 1 })).expect(400);
    expect(orders).toHaveLength(0);
  });

  it('refuses a customer without a phone number and saves nothing', async () => {
    phone = null;
    const res = await post(body()).expect(409);
    expect(res.body.error).toBe('PHONE_REQUIRED');
    expect(orders).toHaveLength(0);
  });

  it('passes on the order rules, such as the maximum total', async () => {
    const res = await post(
      body({
        fulfilment: 'DELIVERY',
        deliveryAddressLine: '1 High St',
        deliveryPostcode: 'M14 5AA',
      }),
    ).expect(400);
    expect(res.body.error).toBe('OUTSIDE_DELIVERY_AREA');
    expect(orders).toHaveLength(0);
  });

  it('keeps a declined order as payment failed', async () => {
    await post(body({ paymentToken: 'sim_declined' })).expect(402);
    expect(orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'FAILED',
    });
    const res = await get('/orders').expect(200);
    expect(res.body[0].statusLabel).toBe('Payment failed');
  });

  it('refunds when the paid order cannot be saved', async () => {
    const refund = vi.spyOn(payments, 'refund');
    failNextAudit = true;
    const res = await post(body()).expect(500);
    expect(res.body.error).toBe('ORDER_NOT_SAVED');
    expect(refund).toHaveBeenCalledTimes(1);
    expect(orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('says so plainly when the refund fails too', async () => {
    vi.spyOn(payments, 'refund').mockRejectedValue(new Error('provider down'));
    failNextAudit = true;
    const res = await post(body()).expect(500);
    expect(res.body.error).toBe('ORDER_NOT_REFUNDED');
    expect(orders[0].paymentReference).toBeDefined();
  });

  it('leaves an order pending when the payment outcome is unknown', async () => {
    vi.spyOn(payments, 'charge').mockRejectedValue(new Error('timeout'));
    await post(body()).expect(503);
    expect(orders[0]).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    });
  });

  it("hides another customer's order", async () => {
    const res = await post(body()).expect(201);
    await get(`/orders/${res.body.reference}`).expect(200);
    await get(`/orders/${res.body.reference}`, 'token-b').expect(404);
    expect((await get('/orders', 'token-b').expect(200)).body).toEqual([]);
  });

  it('answers a repeated attempt with the same order and charges once', async () => {
    const charge = vi.spyOn(payments, 'charge');
    const data = body();
    const first = await post(data).expect(201);
    const second = await post(data).expect(201);
    expect(second.body.reference).toBe(first.body.reference);
    expect(orders).toHaveLength(1);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('charges once when the same attempt arrives twice at once', async () => {
    const charge = vi.spyOn(payments, 'charge');
    const data = body();
    await Promise.all([post(data), post(data)]);
    expect(orders).toHaveLength(1);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('repeats a decline without charging again', async () => {
    const charge = vi.spyOn(payments, 'charge');
    const data = body({ paymentToken: 'sim_declined' });
    await post(data).expect(402);
    await post(data).expect(402);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('requires a checkout key', async () => {
    await post(body({ checkoutKey: undefined })).expect(400);
    expect(orders).toHaveLength(0);
  });

  it('quotes a total without saving, charging or showing commission', async () => {
    const res = await request(app.getHttpServer())
      .post('/orders/quote')
      .set('Cookie', `${SESSION_COOKIE_NAME}=token-a`)
      .send({
        restaurantId: RESTAURANT_ID,
        fulfilment: 'COLLECTION',
        lines: [{ dishId: DISH_ID, quantity: 2 }],
      })
      .expect(200);
    expect(res.body.totals.totalInPence).toBe(1800);
    expect(res.body.totals).not.toHaveProperty('commissionInPence');
    expect(orders).toHaveLength(0);
  });

  it('uses a typed phone number only when the account has none', async () => {
    phone = null;
    await post(body({ phone: '07700 900999' })).expect(201);
    expect(orders[0].customerPhone).toBe('07700 900999');
  });

  it('saves 10% commission and the restaurant earnings on the order', async () => {
    await post(body({ fulfilment: 'DELIVERY', deliveryAddressLine: '1 High St', deliveryPostcode: 'M1 1AE' })).expect(201);
    expect(orders[0]).toMatchObject({
      subtotalInPence: 1800,
      commissionBasisPoints: 1000,
      commissionInPence: 180,
      deliveryFeeInPence: 250,
      serviceFeeInPence: 0,
      restaurantEarningsInPence: 1800 - 180 + 250,
      currency: 'GBP',
    });
  });

  it('uses the restaurant\'s own commission rate when it has one', async () => {
    restaurant.commissionBasisPoints = 500;
    await post(body()).expect(201);
    expect(orders[0]).toMatchObject({ commissionBasisPoints: 500, commissionInPence: 90 });
    restaurant.commissionBasisPoints = null;
  });

  it('refuses a restaurant with an unsupported currency', async () => {
    restaurant.currency = 'USD';
    await post(body()).expect(404);
    expect(orders).toHaveLength(0);
    restaurant.currency = 'GBP';
  });
});
