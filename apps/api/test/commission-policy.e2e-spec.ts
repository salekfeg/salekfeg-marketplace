import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { COMMISSION_POLICY_VERSION } from './../src/payments/money.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let restaurant: Row = {};
let platformRate: number | undefined = 1000;
const audits: Row[] = [];

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const id = ['owner', 'nobody'].find(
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
      where.ownerId === 'owner' ? { ...restaurant } : null,
    update: async ({ data }: { data: Row }) => Object.assign(restaurant, data),
  },
  platformSettings: {
    findUnique: async () =>
      platformRate === undefined
        ? null
        : { commissionBasisPoints: platformRate },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      audits.push(data);
      return data;
    },
  },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
    work(prismaMock),
};

describe('Commission policy (e2e)', () => {
  let app: INestApplication<App>;
  const send = (method: 'get' | 'post', path: string, who = 'owner') =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);

  beforeEach(async () => {
    restaurant = {
      id: 'r1',
      commissionBasisPoints: null,
      commissionPolicyAcceptedAt: null,
      commissionPolicyVersion: null,
      commissionAcceptedBasisPoints: null,
    };
    platformRate = 1000;
    audits.length = 0;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('needs a login and a restaurant', async () => {
    await request(app.getHttpServer())
      .get('/me/restaurant/commission-policy')
      .expect(401);
    await send('get', '/me/restaurant/commission-policy', 'nobody').expect(404);
    await send(
      'post',
      '/me/restaurant/commission-policy/accept',
      'nobody',
    ).expect(404);
  });

  it('shows the 10% default and that nothing has been agreed', async () => {
    const res = await send('get', '/me/restaurant/commission-policy').expect(
      200,
    );
    expect(res.body).toMatchObject({
      currentVersion: COMMISSION_POLICY_VERSION,
      commissionBasisPoints: 1000,
      accepted: false,
    });
  });

  it('stores the agreed version, rate and time, and logs it once', async () => {
    const res = await send(
      'post',
      '/me/restaurant/commission-policy/accept',
    ).expect(200);
    expect(res.body).toMatchObject({
      accepted: true,
      acceptedBasisPoints: 1000,
    });
    expect(restaurant).toMatchObject({
      commissionPolicyVersion: COMMISSION_POLICY_VERSION,
      commissionAcceptedBasisPoints: 1000,
    });
    await send('post', '/me/restaurant/commission-policy/accept').expect(200);
    expect(audits).toHaveLength(1);
  });

  it('asks again when the rate changes', async () => {
    await send('post', '/me/restaurant/commission-policy/accept').expect(200);
    restaurant.commissionBasisPoints = 800;
    const res = await send('get', '/me/restaurant/commission-policy').expect(
      200,
    );
    expect(res.body).toMatchObject({
      commissionBasisPoints: 800,
      accepted: false,
    });
  });
});
