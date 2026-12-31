import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { addDays, todayInLondon } from './../src/common/dates.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const PACKAGE_ID = '11111111-1111-4111-8111-111111111111';
let bookings: Row[] = [];
let blocked: Row[] = [];

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object') {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('lte' in value) return row[key] <= value.lte;
    }
    return row[key] === value;
  });

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const id = ['customer', 'chef', 'stranger'].find(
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
  user: {
    findUnique: async () => ({
      firstName: 'Ada',
      lastName: 'Obi',
      phone: '07700 900123',
    }),
  },
  chefPackage: {
    findFirst: async () => ({
      name: 'Dinner party',
      chefProfile: {
        id: 'p1',
        userId: 'chef',
        availableWeekdays: [1, 2, 3, 4, 5, 6, 7],
        minimumNoticeDays: 2,
        blockedDates: blocked,
      },
    }),
  },
  chefProfile: {
    findUnique: async ({ where }: { where: Row }) =>
      where.userId === 'chef'
        ? { id: 'p1', status: 'APPROVED', stripeAccountStatus: 'ACTIVE' }
        : null,
  },
  chefBooking: {
    create: async ({ data }: { data: Row }) => {
      const row = {
        id: 'b1',
        status: 'REQUESTED',
        priceInPence: null,
        declineReason: null,
        ...data,
        chefProfile: { displayName: 'Chef Tunde' },
      };
      bookings.push(row);
      return row;
    },
    findFirst: async ({ where }: { where: Row }) =>
      bookings.find((r) => matches(r, where)) ?? null,
    findFirstOrThrow: async ({ where }: { where: Row }) =>
      bookings.find((r) => matches(r, where)),
    findMany: async ({ where }: { where: Row }) =>
      bookings.filter((r) => matches(r, where)),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = bookings.filter((r) => matches(r, where));
      found.forEach((r) => Object.assign(r, data));
      return { count: found.length };
    },
  },
  auditLog: { create: async () => ({}) },
};

describe('Chef bookings (e2e)', () => {
  let app: INestApplication<App>;
  const date = addDays(todayInLondon(), 10);

  const send = (method: 'get' | 'post', path: string, who: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);
  const ask = (extra: Row = {}, who = 'customer') =>
    send('post', '/bookings', who).send({
      packageId: PACKAGE_ID,
      date,
      time: '18:30',
      guests: 6,
      hasIngredients: true,
      addressLine: '1 High Street',
      postcode: 'm1 1ae',
      ...extra,
    });
  const act = (path: string, who: string, body: Row = {}) =>
    send('post', path, who).send(body);

  beforeEach(async () => {
    bookings = [];
    blocked = [];
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('refuses visitors, self-booking, early dates, days off and 51 guests', async () => {
    await request(app.getHttpServer()).post('/bookings').send({}).expect(401);
    await ask({}, 'chef').expect(400);
    await ask({ date: addDays(todayInLondon(), 1) }).expect(400);
    await ask({ guests: 51 }).expect(400);
    blocked = [{ date: new Date(`${date}T00:00:00.000Z`) }];
    await ask().expect(400);
    expect(bookings).toHaveLength(0);
  });

  it('hides the address from the chef until the customer has paid', async () => {
    const ref = (await ask().expect(201)).body.reference;
    let seen = (await send('get', '/me/chef/bookings', 'chef').expect(200))
      .body[0];
    expect(seen).toMatchObject({
      postcode: 'M1',
      addressLine: null,
      customerPhone: null,
      customerName: 'Ada',
    });
    await act(`/me/chef/bookings/${ref}/quote`, 'chef', {
      priceInPence: 25000,
    }).expect(200);
    const res = await act(`/bookings/${ref}/approve`, 'customer').expect(200);
    expect(res.body.status).toBe('AWAITING_PAYMENT');
    // Approved is not enough: the address stays hidden until the money is in.
    seen = (await send('get', '/me/chef/bookings', 'chef').expect(200)).body[0];
    expect(seen).toMatchObject({ addressLine: null, customerPhone: null });
    bookings[0].status = 'CONFIRMED';
    seen = (await send('get', '/me/chef/bookings', 'chef').expect(200)).body[0];
    expect(seen).toMatchObject({
      postcode: 'M1 1AE',
      addressLine: '1 High Street',
    });
  });

  it('keeps strangers out and refuses approval before a price', async () => {
    const ref = (await ask().expect(201)).body.reference;
    await act(`/bookings/${ref}/approve`, 'customer').expect(409);
    await act(`/bookings/${ref}/cancel`, 'stranger').expect(404);
    await act(`/me/chef/bookings/${ref}/quote`, 'stranger', {
      priceInPence: 500,
    }).expect(404);
  });

  it('expires an unanswered request', async () => {
    const ref = (await ask().expect(201)).body.reference;
    bookings[0].expiresAt = new Date(Date.now() - 1000);
    await act(`/me/chef/bookings/${ref}/quote`, 'chef', {
      priceInPence: 500,
    }).expect(409);
    expect(bookings[0].status).toBe('EXPIRED');
  });
});
