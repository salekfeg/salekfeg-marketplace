import { INestApplication, Logger } from '@nestjs/common';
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

let order: Row = {};
const audits: Row[] = [];

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
    }
    return row[key] === value;
  });

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const id = ['owner', 'other'].find(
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
  order: {
    findFirst: async ({ where }: { where: Row }) =>
      matches(order, where) ? { ...order } : null,
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (!matches(order, where)) return { count: 0 };
      Object.assign(order, data);
      return { count: 1 };
    },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      audits.push(data);
      return data;
    },
  },
};

describe('Customer confirmation and problems (e2e)', () => {
  let app: INestApplication<App>;
  const post = (path: string, who = 'owner') =>
    request(app.getHttpServer())
      .post(path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);

  beforeEach(async () => {
    Logger.overrideLogger(false);
    audits.length = 0;
    order = {
      id: 'o1',
      reference: 'SF-AAAAAAAA',
      customerId: 'owner',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      payoutStatus: 'NOT_ELIGIBLE',
      fulfilment: 'COLLECTION',
      restaurantName: 'Mama Put',
      customerName: 'Ada',
      customerPhone: '07700 900123',
      note: null,
      subtotalInPence: 1800,
      deliveryFeeInPence: 0,
      serviceFeeInPence: 0,
      totalInPence: 1800,
      statusReason: null,
      createdAt: new Date(),
      placedAt: new Date(),
      completedAt: new Date(),
      estimatedReadyAt: null,
      customerConfirmedAt: null,
      problemReportedAt: null,
      items: [],
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('makes a completed order ready for payout approval when the customer confirms it', async () => {
    const res = await post('/orders/SF-AAAAAAAA/confirm-received').expect(200);
    expect(order.payoutStatus).toBe('ELIGIBLE');
    expect(order.customerConfirmedAt).toBeInstanceOf(Date);
    expect(res.body.receivedConfirmedAt).toBeTruthy();
    expect(audits.map((a) => a.action)).toEqual(['order.received_confirmed']);
  });

  it('does nothing more the second time, and never shows payout details to the customer', async () => {
    await post('/orders/SF-AAAAAAAA/confirm-received').expect(200);
    const again = await post('/orders/SF-AAAAAAAA/confirm-received').expect(
      200,
    );
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(again.body)).not.toMatch(
      /payout|earnings|commission/i,
    );
  });

  it("will not confirm someone else's order, or one the restaurant has not completed", async () => {
    await post('/orders/SF-AAAAAAAA/confirm-received', 'other').expect(404);
    order.status = 'PREPARING';
    expect(
      (await post('/orders/SF-AAAAAAAA/confirm-received').expect(409)).body
        .error,
    ).toBe('CANNOT_CONFIRM');
    expect(order.payoutStatus).toBe('NOT_ELIGIBLE');
  });

  it('holds the payout when the customer reports a problem, and then refuses to confirm', async () => {
    order.payoutStatus = 'ELIGIBLE';
    await post('/orders/SF-AAAAAAAA/report-problem').send({}).expect(400);
    const res = await post('/orders/SF-AAAAAAAA/report-problem')
      .send({ note: 'It never came' })
      .expect(200);
    expect(order).toMatchObject({
      payoutStatus: 'NOT_ELIGIBLE',
      problemNote: 'It never came',
    });
    expect(res.body.problemReportedAt).toBeTruthy();
    expect(
      (await post('/orders/SF-AAAAAAAA/confirm-received').expect(409)).body
        .error,
    ).toBe('CANNOT_CONFIRM');
  });

  it('cannot report a problem after the restaurant has been paid', async () => {
    order.payoutStatus = 'TRANSFERRED';
    expect(
      (
        await post('/orders/SF-AAAAAAAA/report-problem')
          .send({ note: 'Cold' })
          .expect(409)
      ).body.error,
    ).toBe('CANNOT_REPORT');
    await post('/orders/SF-AAAAAAAA/report-problem', 'other')
      .send({ note: 'Cold' })
      .expect(404);
  });
});
