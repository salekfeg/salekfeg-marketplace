import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  CONNECT_GATEWAY,
  type ConnectedAccountFacts,
} from './../src/payments/connect-gateway.js';
import { COMMISSION_POLICY_VERSION } from './../src/payments/money.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let restaurant: Row = {};
const audits: Row[] = [];
let facts: ConnectedAccountFacts;

const gateway = {
  created: 0,
  createAccount: async () => {
    gateway.created += 1;
    return { accountId: 'acct_test_1' };
  },
  createOnboardingLink: async ({ accountId }: { accountId: string }) => ({
    url: `https://connect.stripe.test/${accountId}`,
  }),
  retrieveAccount: async () => facts,
};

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
  user: { findUnique: async () => ({ email: 'owner@example.com' }) },
  platformSettings: {
    findUnique: async () => ({ commissionBasisPoints: 1000 }),
  },
  restaurant: {
    findUnique: async ({ where }: { where: Row }) =>
      where.ownerId === 'owner' ? { ...restaurant } : null,
    update: async ({ data }: { data: Row }) => Object.assign(restaurant, data),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (
        where.stripeConnectedAccountId === null &&
        restaurant.stripeConnectedAccountId
      ) {
        return { count: 0 };
      }
      Object.assign(restaurant, data);
      return { count: 1 };
    },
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

describe('Restaurant payments (e2e)', () => {
  let app: INestApplication<App>;
  const send = (method: 'get' | 'post', path: string, who = 'owner') =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);

  async function start(gatewayValue: unknown = gateway) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(CONNECT_GATEWAY)
      .useValue(gatewayValue)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  }

  beforeEach(() => {
    restaurant = {
      id: 'r1',
      name: 'Mama Put',
      status: 'APPROVED',
      country: 'GB',
      stripeConnectedAccountId: null,
      stripeAccountStatus: 'NOT_STARTED',
      stripeOnboardingCompleted: false,
      commissionBasisPoints: null,
      commissionPolicyAcceptedAt: new Date(),
      commissionPolicyVersion: COMMISSION_POLICY_VERSION,
      commissionAcceptedBasisPoints: 1000,
    };
    gateway.created = 0;
    audits.length = 0;
    facts = {
      transfersActive: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      requirementsDue: false,
      disabledReason: null,
    };
  });
  afterEach(() => app.close());

  it('needs a login and a restaurant', async () => {
    await start();
    await request(app.getHttpServer())
      .get('/me/restaurant/payments')
      .expect(401);
    await send('get', '/me/restaurant/payments', 'nobody').expect(404);
    await send('post', '/me/restaurant/payments/onboarding', 'nobody').expect(
      404,
    );
  });

  it('creates one connected account, however many times the button is pressed', async () => {
    await start();
    const first = await send(
      'post',
      '/me/restaurant/payments/onboarding',
    ).expect(200);
    expect(first.body.url).toBe('https://connect.stripe.test/acct_test_1');
    await send('post', '/me/restaurant/payments/onboarding').expect(200);
    expect(gateway.created).toBe(1);
    expect(restaurant).toMatchObject({
      stripeConnectedAccountId: 'acct_test_1',
      stripeAccountStatus: 'PENDING',
    });
  });

  it('never shows the Stripe account id to the browser', async () => {
    await start();
    await send('post', '/me/restaurant/payments/onboarding').expect(200);
    const res = await send('get', '/me/restaurant/payments').expect(200);
    expect(JSON.stringify(res.body)).not.toContain('acct_');
    expect(res.body).toMatchObject({ started: true, canReceivePayouts: false });
  });

  it('refuses before approval, without agreed commission terms, or in another country', async () => {
    await start();
    restaurant.status = 'PENDING_APPROVAL';
    expect(
      (await send('post', '/me/restaurant/payments/onboarding').expect(409))
        .body.error,
    ).toBe('NOT_APPROVED');
    restaurant.status = 'APPROVED';
    restaurant.commissionPolicyVersion = null;
    expect(
      (await send('post', '/me/restaurant/payments/onboarding').expect(409))
        .body.error,
    ).toBe('COMMISSION_NOT_ACCEPTED');
    restaurant.commissionPolicyVersion = COMMISSION_POLICY_VERSION;
    restaurant.country = 'NG';
    expect(
      (await send('post', '/me/restaurant/payments/onboarding').expect(409))
        .body.error,
    ).toBe('COUNTRY_NOT_SUPPORTED');
    expect(gateway.created).toBe(0);
  });

  it('becomes ACTIVE only after Stripe says everything is ready, and logs the change', async () => {
    await start();
    await send('post', '/me/restaurant/payments/onboarding').expect(200);
    facts.requirementsDue = true;
    let res = await send('post', '/me/restaurant/payments/refresh').expect(200);
    expect(res.body).toMatchObject({
      stripeStatus: 'RESTRICTED',
      canReceivePayouts: false,
    });
    facts.requirementsDue = false;
    res = await send('post', '/me/restaurant/payments/refresh').expect(200);
    expect(res.body).toMatchObject({
      stripeStatus: 'ACTIVE',
      canReceivePayouts: true,
    });
    expect(audits.map((a) => a.action)).toContain(
      'restaurant.stripe_status_changed',
    );
  });

  it('cannot refresh before onboarding has started', async () => {
    await start();
    await send('post', '/me/restaurant/payments/refresh').expect(409);
  });

  it('says setup is unavailable when Stripe is not configured', async () => {
    await start(null);
    const res = await send('post', '/me/restaurant/payments/onboarding').expect(
      503,
    );
    expect(res.body.error).toBe('PAYMENTS_NOT_CONFIGURED');
    expect(
      (await send('get', '/me/restaurant/payments').expect(200)).body.available,
    ).toBe(false);
  });

  it('turns a Stripe failure into a safe message', async () => {
    await start({
      ...gateway,
      createAccount: async () => {
        throw new Error('sk_test_SECRET leaked in an error');
      },
    });
    const res = await send('post', '/me/restaurant/payments/onboarding').expect(
      502,
    );
    expect(JSON.stringify(res.body)).not.toContain('sk_test');
  });

  it('keeps an existing connected account and never creates a second one', async () => {
    await start();
    restaurant.stripeConnectedAccountId = 'acct_existing_1';
    restaurant.stripeAccountStatus = 'PENDING';
    const res = await send('post', '/me/restaurant/payments/onboarding').expect(
      200,
    );
    expect(res.body.url).toBe('https://connect.stripe.test/acct_existing_1');
    expect(gateway.created).toBe(0);
    expect(restaurant.stripeConnectedAccountId).toBe('acct_existing_1');
  });
});
