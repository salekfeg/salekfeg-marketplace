import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { OrderLifecycleService } from './../src/orders/order-lifecycle.service.js';
import { PAYMENT_PROVIDER } from './../src/payments/payment-provider.js';
import { SimulatedPaymentProvider } from './../src/payments/simulated-payment.provider.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let orders: Row[] = [];
let restaurantStatus = 'APPROVED';
let payments = new SimulatedPaymentProvider();

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('gt' in value) return row[key] > value.gt;
      if ('lte' in value) return row[key] <= value.lte;
    }
    return row[key] === value;
  });

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const id = ['customer', 'owner', 'stranger'].find(
        (t) => hashToken(t) === where.tokenHash,
      );
      return id
        ? {
            id,
            expiresAt: new Date(Date.now() + 3_600_000),
            lastUsedAt: new Date(),
            user: { id, status: 'ACTIVE', roles: [{ role: 'CUSTOMER' }] },
          }
        : null;
    },
    update: async () => ({}),
  },
  restaurant: {
    findUnique: async ({ where }: { where: Row }) =>
      where.ownerId === 'owner' ? { id: 'r1', status: restaurantStatus } : null,
  },
  order: {
    findFirst: async ({ where }: { where: Row }) => {
      const found = orders.find((row) => matches(row, where));
      return found ? { ...found } : null;
    },
    findMany: async ({ where }: { where: Row }) =>
      orders.filter((row) => matches(row, where)).map((row) => ({ ...row })),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
  },
  payment: { updateMany: async () => ({ count: 0 }) },
  auditLog: { create: async () => ({}) },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
    work(prismaMock),
};

describe('Order moves (e2e)', () => {
  let app: INestApplication<App>;
  let reference: string;

  const send = (method: 'get' | 'post', path: string, who: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);
  const move = (status: string, extra: Row = {}, who = 'owner') =>
    send('post', `/me/restaurant/orders/${reference}/status`, who).send({
      status,
      ...extra,
    });
  const cancel = (who = 'customer') =>
    send('post', `/orders/${reference}/cancel`, who);

  beforeEach(async () => {
    Logger.overrideLogger(false);
    restaurantStatus = 'APPROVED';
    payments = new SimulatedPaymentProvider();
    reference = 'SF-AAAAAAAA';
    const charge = await payments.charge({
      amountInPence: 900,
      orderReference: reference,
      paymentToken: 'sim_success',
    });
    if (!charge.ok) throw new Error('setup');
    orders = [
      {
        id: randomUUID(),
        reference,
        customerId: 'customer',
        restaurantId: 'r1',
        status: 'PLACED',
        paymentStatus: 'PAID',
        paymentReference: charge.paymentReference,
        fulfilment: 'COLLECTION',
        totalInPence: 900,
        commissionInPence: 0,
        statusReason: null,
        placedAt: new Date(),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 600_000),
        items: [],
      },
    ];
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

  it('lets the restaurant take a collection order to completed', async () => {
    for (const status of ['ACCEPTED', 'PREPARING', 'READY', 'COMPLETED']) {
      await move(status).expect(201);
    }
    expect(orders[0]).toMatchObject({
      status: 'COMPLETED',
      paymentStatus: 'PAID',
    });
    expect(orders[0].completedAt).toBeInstanceOf(Date);
  });

  it('refuses skipped steps', async () => {
    await move('READY').expect(409);
    expect(orders[0].status).toBe('PLACED');
  });

  it('needs a reason to reject, then refunds', async () => {
    await move('REJECTED').expect(400);
    await move('REJECTED', { reason: 'Out of rice' }).expect(201);
    expect(orders[0]).toMatchObject({
      status: 'REJECTED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('keeps other people out', async () => {
    await move('ACCEPTED', {}, 'stranger').expect(404);
    await cancel('stranger').expect(404);
    expect(orders[0].status).toBe('PLACED');
  });

  it('lets a suspended restaurant reject but not accept', async () => {
    restaurantStatus = 'SUSPENDED';
    await move('ACCEPTED').expect(409);
    await move('REJECTED', { reason: 'Closed' }).expect(201);
  });

  it('lets the customer cancel before acceptance, with a refund', async () => {
    await cancel().expect(200);
    expect(orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('refuses a cancel after acceptance', async () => {
    await move('ACCEPTED').expect(201);
    await cancel().expect(409);
    expect(orders[0].paymentStatus).toBe('PAID');
  });

  it('refuses a late accept, and the timer expires and refunds the order', async () => {
    orders[0].expiresAt = new Date(Date.now() - 1000);
    await move('ACCEPTED').expect(409);
    await app.get(OrderLifecycleService).sweep();
    expect(orders[0]).toMatchObject({
      status: 'EXPIRED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('retries a refund that failed', async () => {
    vi.spyOn(payments, 'refund').mockRejectedValueOnce(new Error('down'));
    await cancel().expect(200);
    expect(orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'PAID',
    });
    await app.get(OrderLifecycleService).sweep();
    expect(orders[0].paymentStatus).toBe('REFUNDED');
  });

  it('makes a completed order ready for payout approval after 48 hours with no complaint', async () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
    const base = {
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      payoutStatus: 'NOT_ELIGIBLE',
      problemReportedAt: null,
    };
    orders = [
      {
        ...orders[0],
        ...base,
        id: 'old',
        reference: 'SF-OLDOLDOL',
        completedAt: hoursAgo(49),
      },
      {
        ...orders[0],
        ...base,
        id: 'new',
        reference: 'SF-NEWNEWNE',
        completedAt: hoursAgo(47),
      },
      {
        ...orders[0],
        ...base,
        id: 'bad',
        reference: 'SF-BADBADBA',
        completedAt: hoursAgo(60),
        problemReportedAt: new Date(),
      },
    ];
    await app.get(OrderLifecycleService).sweep();
    expect(orders.map((o) => [o.id, o.payoutStatus])).toEqual([
      ['old', 'ELIGIBLE'],
      ['new', 'NOT_ELIGIBLE'],
      ['bad', 'NOT_ELIGIBLE'],
    ]);
  });

  it('never pays out an order that ends cancelled, rejected or expired', async () => {
    await move('REJECTED', { reason: 'Out of rice' }).expect(201);
    expect(orders[0].payoutStatus).toBe('CANCELLED');
  });
});
