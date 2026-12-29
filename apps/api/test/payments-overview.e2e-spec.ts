import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

let payments: Row[] = [];
let orders: Row[] = [];
let transfers: Row[] = [];
let audits: Row[] = [];

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true; // "no filter", as in Prisma
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('gt' in value) return row[key] > value.gt;
      if ('gte' in value) return row[key] >= value.gte;
    }
    return row[key] === value;
  });

// Groups rows the way Prisma's groupBy does, so the real service code runs unchanged.
const groupBy =
  (rows: () => Row[]) =>
  async ({ by, where, _sum }: { by: string[]; where?: Row; _sum: Row }) => {
    const groups = new Map<string, Row[]>();
    for (const row of rows().filter((r) => matches(r, where))) {
      const key = JSON.stringify(by.map((field) => row[field]));
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups.values()].map((group) => ({
      ...Object.fromEntries(by.map((field) => [field, group[0]![field]])),
      _count: { _all: group.length },
      _sum: Object.fromEntries(
        Object.keys(_sum).map((field) => [
          field,
          group.reduce((total, r) => total + (r[field] ?? 0), 0),
        ]),
      ),
    }));
  };

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const id = ['admin', 'customer'].find(
        (t) => hashToken(t) === where.tokenHash,
      );
      return id
        ? {
            id,
            expiresAt: new Date(Date.now() + 3_600_000),
            lastUsedAt: new Date(),
            user: {
              id,
              status: 'ACTIVE',
              roles: [{ role: id === 'admin' ? 'ADMIN' : 'CUSTOMER' }],
            },
          }
        : null;
    },
    update: async () => ({}),
  },
  payment: { groupBy: groupBy(() => payments) },
  order: { groupBy: groupBy(() => orders) },
  transfer: { groupBy: groupBy(() => transfers) },
  auditLog: {
    findMany: async ({ where }: { where: Row }) =>
      audits.filter((a) => matches(a, where)),
  },
};

describe('Payments overview (e2e)', () => {
  let app: INestApplication<App>;
  const get = (path: string, who = 'admin') =>
    request(app.getHttpServer())
      .get(path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);

  const order = (
    id: string,
    payoutStatus: string,
    commission: number,
    earnings: number,
    extra: Row = {},
  ) => ({
    id,
    paymentStatus: 'PAID',
    placedAt: daysAgo(1),
    currency: 'GBP',
    payoutStatus,
    commissionInPence: commission,
    serviceFeeInPence: 0,
    restaurantEarningsInPence: earnings,
    totalInPence: earnings + commission,
    ...extra,
  });

  beforeEach(async () => {
    payments = [
      {
        status: 'SUCCEEDED',
        currency: 'GBP',
        amountInPence: 1800,
        refundedInPence: 0,
        paidAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
      {
        status: 'REFUNDED',
        currency: 'GBP',
        amountInPence: 900,
        refundedInPence: 900,
        paidAt: daysAgo(2),
        updatedAt: daysAgo(2),
      },
      {
        status: 'PARTIALLY_REFUNDED',
        currency: 'GBP',
        amountInPence: 2000,
        refundedInPence: 500,
        paidAt: daysAgo(3),
        updatedAt: daysAgo(3),
      },
      {
        status: 'PENDING',
        currency: 'GBP',
        amountInPence: 1000,
        refundedInPence: 0,
        paidAt: null,
        updatedAt: daysAgo(1),
      },
      {
        status: 'SUCCEEDED',
        currency: 'GBP',
        amountInPence: 5000,
        refundedInPence: 0,
        paidAt: daysAgo(100),
        updatedAt: daysAgo(100),
      },
    ];
    orders = [
      order('o1', 'TRANSFERRED', 200, 2050),
      order('o2', 'ELIGIBLE', 100, 900),
      order('o3', 'NOT_ELIGIBLE', 50, 450),
      order('o4', 'APPROVED', 30, 270),
      order('o5', 'FAILED', 20, 180),
      order('o6', 'CANCELLED', 99, 999),
      order('o7', 'TRANSFERRED', 10, 90, { currency: 'USD' }),
      order('o8', 'ELIGIBLE', 40, 360, { serviceFeeInPence: 25 }),
      // Refunded, so nothing is owed on it and it is not Salekfeg's money either.
      order('o9', 'ELIGIBLE', 77, 700, { paymentStatus: 'REFUNDED' }),
    ];
    transfers = [
      {
        status: 'SUCCEEDED',
        currency: 'GBP',
        amountInPence: 2050,
        createdAt: daysAgo(1),
      },
      {
        status: 'FAILED',
        currency: 'GBP',
        amountInPence: 180,
        createdAt: daysAgo(1),
      },
      {
        status: 'REVERSED',
        currency: 'GBP',
        amountInPence: 300,
        createdAt: daysAgo(1),
      },
      {
        status: 'PENDING',
        currency: 'GBP',
        amountInPence: 270,
        createdAt: daysAgo(1),
      },
    ];
    audits = [
      {
        action: 'payment.dispute_opened',
        targetId: 'o1',
        createdAt: daysAgo(1),
      },
      {
        action: 'payment.dispute_opened',
        targetId: 'o1',
        createdAt: daysAgo(1),
      },
      { action: 'order.placed', targetId: 'o2', createdAt: daysAgo(1) },
    ];
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('lets only an administrator see it', async () => {
    await request(app.getHttpServer())
      .get('/admin/payouts/overview')
      .expect(401);
    await get('/admin/payouts/overview', 'customer').expect(403);
    await get('/admin/payouts/overview?range=forever').expect(400);
  });

  it('adds up every figure in whole pence, for all time', async () => {
    const res = await get('/admin/payouts/overview?range=all').expect(200);
    expect(res.body.range).toBe('all');
    expect(res.body.currencies.GBP).toEqual({
      paymentsCollected: { count: 4, amountInPence: 1800 + 900 + 2000 + 5000 },
      refunds: { count: 2, amountInPence: 900 + 500 },
      platformCommission: {
        paidOutInPence: 200,
        pendingInPence: 100 + 50 + 30 + 20 + 40,
      },
      serviceFees: { amountInPence: 25 },
      restaurantEarnings: {
        paidOutInPence: 2050,
        pendingInPence: 900 + 450 + 270 + 180 + 360,
      },
      pendingPayouts: {
        count: 5,
        amountInPence: 900 + 450 + 270 + 180 + 360,
        awaitingConfirmation: 1,
        awaitingApproval: 2,
        approved: 1,
        failed: 1,
      },
      transfers: {
        completed: { count: 1, amountInPence: 2050 },
        failed: { count: 1, amountInPence: 180 },
        reversed: { count: 1, amountInPence: 300 },
      },
      disputes: { count: 1, amountInPence: 2050 + 200 },
    });
  });

  it('leaves out a cancelled order, an unpaid payment and a pending transfer', async () => {
    const gbp = (await get('/admin/payouts/overview?range=all').expect(200))
      .body.currencies.GBP;
    expect(gbp.paymentsCollected.amountInPence).toBe(9700); // the 1000 pending payment is left out
    expect(gbp.platformCommission.pendingInPence).toBe(240); // not the 99 on the cancelled order
    expect(
      gbp.transfers.completed.count +
        gbp.transfers.failed.count +
        gbp.transfers.reversed.count,
    ).toBe(3);
  });

  it('only counts the chosen period', async () => {
    const res = await get('/admin/payouts/overview?range=30d').expect(200);
    expect(res.body.currencies.GBP.paymentsCollected).toEqual({
      count: 3,
      amountInPence: 4700,
    });
    // The default is 30 days.
    const byDefault = await get('/admin/payouts/overview').expect(200);
    expect(byDefault.body.range).toBe('30d');
  });

  it('keeps currencies apart and always lists the supported one', async () => {
    const res = await get('/admin/payouts/overview?range=all').expect(200);
    expect(res.body.currencies.USD.restaurantEarnings.paidOutInPence).toBe(90);
    expect(res.body.currencies.GBP.restaurantEarnings.paidOutInPence).toBe(
      2050,
    );
    orders = [];
    payments = [];
    transfers = [];
    audits = [];
    const none = await get('/admin/payouts/overview?range=all').expect(200);
    expect(Object.keys(none.body.currencies)).toEqual(['GBP']);
    expect(none.body.currencies.GBP.paymentsCollected).toEqual({
      count: 0,
      amountInPence: 0,
    });
  });

  it('is not mistaken for an order reference', async () => {
    // "overview" is a fixed route, so it is never looked up as an order.
    await get('/admin/payouts/overview?range=7d').expect(200);
  });
});
