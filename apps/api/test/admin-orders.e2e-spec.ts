import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PAYMENT_PROVIDER } from './../src/payments/payment-provider.js';
import { SimulatedPaymentProvider } from './../src/payments/simulated-payment.provider.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let orders: Row[] = [];
let payments = new SimulatedPaymentProvider();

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
  order: {
    findMany: async () => orders.map((o) => ({ ...o })),
    findUnique: async ({ where }: { where: Row }) => {
      const found = orders.find((o) => o.reference === where.reference);
      return found ? { ...found } : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter(
        (o) =>
          o.id === where.id &&
          (!where.status || o.status === where.status) &&
          (!where.paymentStatus || o.paymentStatus === where.paymentStatus),
      );
      found.forEach((o) => Object.assign(o, data));
      return { count: found.length };
    },
  },
  payment: { updateMany: async () => ({ count: 0 }) },
  auditLog: { create: async () => ({}) },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
    work(prismaMock),
};

describe('Admin orders (e2e)', () => {
  let app: INestApplication<App>;
  const send = (method: 'get' | 'post', path: string, who = 'admin') =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);

  beforeEach(async () => {
    Logger.overrideLogger(false);
    payments = new SimulatedPaymentProvider();
    const charge = await payments.charge({
      amountInPence: 900,
      orderReference: 'SF-AAAAAAAA',
      paymentToken: 'sim_success',
    });
    if (!charge.ok) throw new Error('setup');
    orders = [
      {
        id: 'o1',
        reference: 'SF-AAAAAAAA',
        status: 'ACCEPTED',
        paymentStatus: 'PAID',
        paymentReference: charge.paymentReference,
        paymentProvider: 'simulated',
        fulfilment: 'COLLECTION',
        totalInPence: 900,
        createdAt: new Date(),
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

  it('refuses visitors and customers', async () => {
    await request(app.getHttpServer()).get('/admin/orders').expect(401);
    await send('get', '/admin/orders', 'customer').expect(403);
    await send('post', '/admin/orders/SF-AAAAAAAA/cancel', 'customer').expect(
      403,
    );
    expect(orders[0].status).toBe('ACCEPTED');
  });

  it('lists orders with payment details for the admin', async () => {
    const res = await send('get', '/admin/orders').expect(200);
    expect(res.body[0]).toMatchObject({
      reference: 'SF-AAAAAAAA',
      paymentProvider: 'simulated',
    });
  });

  it('needs a reason, then cancels an accepted order and refunds it', async () => {
    await send('post', '/admin/orders/SF-AAAAAAAA/cancel').send({}).expect(400);
    await send('post', '/admin/orders/SF-AAAAAAAA/cancel')
      .send({ reason: 'Restaurant shut' })
      .expect(200);
    expect(orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
  });

  it('retries a refund only when one is owed', async () => {
    await send('post', '/admin/orders/SF-AAAAAAAA/retry-refund').expect(409);
    orders[0].status = 'CANCELLED';
    await send('post', '/admin/orders/SF-AAAAAAAA/retry-refund').expect(200);
    expect(orders[0].paymentStatus).toBe('REFUNDED');
  });
});
