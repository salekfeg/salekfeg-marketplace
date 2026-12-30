import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { CONNECT_GATEWAY } from './../src/payments/connect-gateway.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from './../src/payments/payment-provider.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Real signatures are made and checked here, the same way Stripe does it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const PLATFORM_SECRET = 'whsec_platform_test_secret';
const CONNECT_SECRET = 'whsec_connect_test_secret';
const signer = new Stripe('sk_test_signing_only');

let orders: Row[] = [];
let payments: Row[] = [];
let webhooks: Row[] = [];
let restaurants: Row[] = [];
let audits: Row[] = [];
let refundCalls: { paymentReference: string; amountInPence: number }[] = [];
let accountFacts: Row = {};
let transfers: Row[] = [];

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
    }
    return row[key] === value;
  });

const provider: PaymentProvider = {
  name: 'stripe',
  mode: 'redirect',
  requiresPayoutReadyRestaurant: true,
  charge: async () => ({
    ok: false,
    reason: 'UNAVAILABLE',
    message: 'not used',
  }),
  refund: async (request) => {
    refundCalls.push(request);
    return { ok: true, refundReference: 're_1' };
  },
};

const gateway = {
  createAccount: async () => ({ accountId: 'acct_1' }),
  createOnboardingLink: async () => ({ url: 'https://x.test' }),
  retrieveAccount: async () => accountFacts,
};

const prismaMock = {
  paymentWebhook: {
    create: async ({ data }: { data: Row }) => {
      if (webhooks.some((w) => w.stripeEventId === data.stripeEventId)) {
        throw Object.assign(new Error('duplicate'), { code: 'P2002' });
      }
      webhooks.push({ processingStatus: 'RECEIVED', ...data });
      return data;
    },
    findUnique: async ({ where }: { where: Row }) =>
      webhooks.find((w) => w.stripeEventId === where.stripeEventId) ?? null,
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = webhooks.find(
        (w) => w.stripeEventId === where.stripeEventId,
      )!;
      return Object.assign(row, data);
    },
  },
  order: {
    findUnique: async ({ where }: { where: Row }) => {
      const found = orders.find((o) => o.id === where.id);
      return found ? { ...found } : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter((o) => matches(o, where));
      found.forEach((o) => Object.assign(o, data));
      return { count: found.length };
    },
  },
  payment: {
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = payments.filter((p) => matches(p, where));
      found.forEach((p) => Object.assign(p, data));
      return { count: found.length };
    },
    findUnique: async ({ where }: { where: Row }) =>
      payments.find(
        (p) => p.stripePaymentIntentId === where.stripePaymentIntentId,
      ) ?? null,
    create: async ({ data }: { data: Row }) => {
      payments.push({ id: `p${payments.length + 1}`, ...data });
      return data;
    },
    update: async ({ where, data }: { where: Row; data: Row }) =>
      Object.assign(
        payments.find((p) => p.id === where.id)!,
        data,
      ),
  },
  transfer: {
    findUnique: async ({ where }: { where: Row }) =>
      transfers.find((t) => t.stripeTransferId === where.stripeTransferId) ??
      null,
    findFirst: async ({ where }: { where: Row }) =>
      transfers.find(
        (t) => t.orderId === where.orderId && t.status === where.status,
      ) ?? null,
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = transfers.filter((t) => matches(t, where));
      found.forEach((t) => Object.assign(t, data));
      return { count: found.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) =>
      Object.assign(
        transfers.find((t) => t.id === where.id)!,
        data,
      ),
  },
  restaurant: {
    findUnique: async ({ where }: { where: Row }) =>
      restaurants.find(
        (r) => r.stripeConnectedAccountId === where.stripeConnectedAccountId,
      ) ?? null,
    update: async ({ where, data }: { where: Row; data: Row }) =>
      Object.assign(
        restaurants.find((r) => r.id === where.id)!,
        data,
      ),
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

describe('Stripe webhooks (e2e)', () => {
  let app: INestApplication<App>;

  const sign = (payload: string, secret = PLATFORM_SECRET) =>
    signer.webhooks.generateTestHeaderString({ payload, secret });

  const deliver = (
    event: Row,
    opts: { path?: string; secret?: string; signature?: string } = {},
  ) => {
    const payload = JSON.stringify(event);
    return request(app.getHttpServer())
      .post(opts.path ?? '/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', opts.signature ?? sign(payload, opts.secret))
      .send(payload);
  };

  const succeeded = (id: string, extra: Row = {}, intent = 'pi_1') => ({
    id,
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: intent,
        amount_received: 1800,
        currency: 'gbp',
        payment_method: 'pm_1',
        metadata: { orderId: 'o1' },
        ...extra,
      },
    },
  });

  beforeEach(async () => {
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    orders = [
      {
        id: 'o1',
        reference: 'SF-AAAAAAAA',
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        paymentReference: null,
        paymentProvider: null,
        fulfilment: 'COLLECTION',
        totalInPence: 1800,
        currency: 'GBP',
        restaurant: { prepTimeMinutes: 20 },
      },
    ];
    payments = [
      {
        id: 'p1',
        orderId: 'o1',
        stripeCheckoutSessionId: 'cs_1',
        stripePaymentIntentId: null,
        amountInPence: 1800,
        status: 'PENDING',
      },
    ];
    webhooks = [];
    transfers = [];
    audits = [];
    refundCalls = [];
    restaurants = [
      {
        id: 'r1',
        stripeConnectedAccountId: 'acct_1',
        stripeAccountStatus: 'PENDING',
        stripeOnboardingCompleted: false,
      },
    ];
    accountFacts = {
      transfersActive: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      requirementsDue: false,
      disabledReason: null,
    };
    Logger.overrideLogger(false);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue(provider)
      .overrideProvider(CONNECT_GATEWAY)
      .useValue(gateway)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  describe('signature checking', () => {
    it('accepts nothing when no webhook secret is set', async () => {
      delete process.env.STRIPE_WEBHOOK_SECRET;
      const res = await deliver(succeeded('evt_1')).expect(503);
      expect(res.body.error).toBe('WEBHOOKS_NOT_CONFIGURED');
      expect(orders[0].status).toBe('PENDING_PAYMENT');
    });

    it('rejects a missing, forged, tampered or wrong-secret signature, and changes nothing', async () => {
      const event = succeeded('evt_1');
      const payload = JSON.stringify(event);
      const server = request(app.getHttpServer());
      await server
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(400);
      await deliver(event, { signature: 't=1,v1=deadbeef' }).expect(400);
      await deliver(event, { secret: 'whsec_somebody_else' }).expect(400);
      // Signed for one body, then the amount is changed in transit.
      const tampered = payload.replace('1800', '1');
      await server
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', sign(payload))
        .send(tampered)
        .expect(400);
      expect(orders[0]).toMatchObject({
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
      });
      expect(webhooks).toHaveLength(0);
    });

    it('checks connect events against the connect secret', async () => {
      await deliver(succeeded('evt_1'), {
        path: '/webhooks/stripe/connect',
      }).expect(400);
      await deliver(
        { id: 'evt_c1', type: 'customer.created', data: { object: {} } },
        { path: '/webhooks/stripe/connect', secret: CONNECT_SECRET },
      ).expect(200);
    });
  });

  describe('payments', () => {
    it('places the order only after a verified payment_intent.succeeded', async () => {
      await deliver(succeeded('evt_1')).expect(200);
      expect(orders[0]).toMatchObject({
        status: 'PLACED',
        paymentStatus: 'PAID',
        paymentProvider: 'stripe',
        paymentReference: 'pi_1',
      });
      expect(orders[0].expiresAt.getTime() - orders[0].placedAt.getTime()).toBe(
        600_000,
      );
      expect(payments[0]).toMatchObject({
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_1',
      });
      expect(audits.map((a) => a.action)).toEqual(['order.placed']);
      expect(webhooks[0]).toMatchObject({
        stripeEventId: 'evt_1',
        processingStatus: 'PROCESSED',
      });
    });

    it('handles a repeated delivery of the same event once', async () => {
      await deliver(succeeded('evt_1')).expect(200);
      const again = await deliver(succeeded('evt_1')).expect(200);
      expect(again.body.duplicate).toBe(true);
      expect(audits).toHaveLength(1);
      expect(webhooks).toHaveLength(1);
    });

    it('does not place an order twice for the same payment sent as a different event', async () => {
      await deliver(succeeded('evt_1')).expect(200);
      await deliver(succeeded('evt_2')).expect(200);
      expect(audits).toHaveLength(1);
      expect(refundCalls).toHaveLength(0);
    });

    it('places nothing when the amount or currency is not what the order costs', async () => {
      await deliver(succeeded('evt_1', { amount_received: 100 })).expect(500);
      await deliver(succeeded('evt_2', { currency: 'usd' })).expect(500);
      expect(orders[0]).toMatchObject({
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
      });
      expect(webhooks.map((w) => w.processingStatus)).toEqual([
        'FAILED',
        'FAILED',
      ]);
    });

    it('ignores a payment that is not one of our checkouts', async () => {
      await deliver(succeeded('evt_1', { metadata: {} })).expect(200);
      expect(webhooks[0].processingStatus).toBe('IGNORED');
      expect(orders[0].status).toBe('PENDING_PAYMENT');
    });

    it('keeps the order open after a failed card, so the customer can try another', async () => {
      await deliver({
        id: 'evt_1',
        type: 'payment_intent.payment_failed',
        data: { object: { id: 'pi_1', metadata: { orderId: 'o1' } } },
      }).expect(200);
      expect(orders[0].status).toBe('PENDING_PAYMENT');
      expect(payments[0].status).toBe('FAILED');
      // ...and a later successful attempt still places it.
      await deliver(succeeded('evt_2')).expect(200);
      expect(orders[0].status).toBe('PLACED');
      expect(payments[0].status).toBe('SUCCEEDED');
    });

    it('cancels an unpaid order when the checkout expires, but never a placed one', async () => {
      const expired = (id: string) => ({
        id,
        type: 'checkout.session.expired',
        data: { object: { id: 'cs_1', metadata: { orderId: 'o1' } } },
      });
      await deliver(expired('evt_1')).expect(200);
      expect(orders[0]).toMatchObject({
        status: 'CANCELLED',
        paymentStatus: 'FAILED',
      });

      orders[0].status = 'PLACED';
      orders[0].paymentStatus = 'PAID';
      await deliver(expired('evt_2')).expect(200);
      expect(orders[0]).toMatchObject({
        status: 'PLACED',
        paymentStatus: 'PAID',
      });
    });
  });

  describe('payments that cannot be used', () => {
    it('refunds a payment that arrives after the order was cancelled', async () => {
      orders[0].status = 'CANCELLED';
      orders[0].paymentStatus = 'FAILED';
      await deliver(succeeded('evt_1')).expect(200);
      expect(refundCalls).toEqual([
        { paymentReference: 'pi_1', amountInPence: 1800 },
      ]);
      expect(orders[0]).toMatchObject({
        status: 'CANCELLED',
        paymentStatus: 'REFUNDED',
      });
      expect(audits.map((a) => a.action)).toContain('order.late_payment');
    });

    it('refunds a second payment for an order that is already paid, and leaves the first alone', async () => {
      await deliver(succeeded('evt_1', {}, 'pi_1')).expect(200);
      await deliver(succeeded('evt_2', {}, 'pi_2')).expect(200);
      expect(refundCalls).toEqual([
        { paymentReference: 'pi_2', amountInPence: 1800 },
      ]);
      expect(orders[0]).toMatchObject({
        status: 'PLACED',
        paymentStatus: 'PAID',
        paymentReference: 'pi_1',
      });
    });

    it('asks Stripe to try again when the refund cannot be made', async () => {
      orders[0].status = 'CANCELLED';
      orders[0].paymentStatus = 'FAILED';
      provider.refund = async () => ({
        ok: false,
        reason: 'UNAVAILABLE',
        message: 'down',
      });
      const res = await deliver(succeeded('evt_1')).expect(500);
      expect(res.body.error).toBe('WEBHOOK_FAILED');
      expect(webhooks[0].processingStatus).toBe('FAILED');
      provider.refund = async (request) => {
        refundCalls.push(request);
        return { ok: true, refundReference: 're_1' };
      };
    });
  });

  describe('refunds, disputes and accounts', () => {
    beforeEach(() => {
      orders[0].status = 'COMPLETED';
      orders[0].paymentStatus = 'PAID';
      orders[0].paymentReference = 'pi_1';
      payments[0] = {
        ...payments[0],
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_1',
      };
    });

    it('records a full refund made in the Stripe dashboard', async () => {
      await deliver({
        id: 'evt_1',
        type: 'charge.refunded',
        data: { object: { payment_intent: 'pi_1', amount_refunded: 1800 } },
      }).expect(200);
      expect(payments[0]).toMatchObject({
        status: 'REFUNDED',
        refundedInPence: 1800,
      });
      expect(orders[0].paymentStatus).toBe('REFUNDED');
    });

    it('records a partial refund without marking the order refunded', async () => {
      await deliver({
        id: 'evt_1',
        type: 'charge.refunded',
        data: { object: { payment_intent: 'pi_1', amount_refunded: 500 } },
      }).expect(200);
      expect(payments[0]).toMatchObject({
        status: 'PARTIALLY_REFUNDED',
        refundedInPence: 500,
      });
      expect(orders[0].paymentStatus).toBe('PAID');
    });

    it('records a dispute in the audit trail', async () => {
      await deliver({
        id: 'evt_1',
        type: 'charge.dispute.created',
        data: { object: { id: 'dp_1', payment_intent: 'pi_1' } },
      }).expect(200);
      expect(audits).toEqual([
        expect.objectContaining({
          action: 'payment.dispute_opened',
          metadata: { disputeId: 'dp_1' },
        }),
      ]);
    });

    it('updates a restaurant’s payout status from a connect account.updated event', async () => {
      await deliver(
        {
          id: 'evt_1',
          type: 'account.updated',
          data: { object: { id: 'acct_1' } },
        },
        { path: '/webhooks/stripe/connect', secret: CONNECT_SECRET },
      ).expect(200);
      expect(restaurants[0]).toMatchObject({
        stripeAccountStatus: 'ACTIVE',
        stripeOnboardingCompleted: true,
      });
    });

    it('records events it does not act on, and answers 200', async () => {
      await deliver({
        id: 'evt_1',
        type: 'customer.created',
        data: { object: { id: 'cus_1' } },
      }).expect(200);
      expect(webhooks[0]).toMatchObject({
        eventType: 'customer.created',
        processingStatus: 'IGNORED',
      });
    });
  });

  describe('transfers', () => {
    beforeEach(() => {
      orders[0].status = 'COMPLETED';
      orders[0].paymentStatus = 'PAID';
      orders[0].payoutStatus = 'APPROVED';
    });

    it('finishes a transfer we asked for but never heard back about', async () => {
      transfers = [
        { id: 't1', orderId: 'o1', status: 'PENDING', stripeTransferId: null },
      ];
      await deliver({
        id: 'evt_1',
        type: 'transfer.created',
        data: { object: { id: 'tr_1', metadata: { orderId: 'o1' } } },
      }).expect(200);
      expect(transfers[0]).toMatchObject({
        status: 'SUCCEEDED',
        stripeTransferId: 'tr_1',
      });
      expect(orders[0].payoutStatus).toBe('TRANSFERRED');
    });

    it('leaves a transfer we already recorded alone', async () => {
      transfers = [
        {
          id: 't1',
          orderId: 'o1',
          status: 'SUCCEEDED',
          stripeTransferId: 'tr_1',
        },
      ];
      orders[0].payoutStatus = 'TRANSFERRED';
      await deliver({
        id: 'evt_1',
        type: 'transfer.created',
        data: { object: { id: 'tr_1', metadata: { orderId: 'o1' } } },
      }).expect(200);
      expect(audits).toHaveLength(0);
    });

    it('marks the payout as not done when Stripe reverses the transfer', async () => {
      transfers = [
        {
          id: 't1',
          orderId: 'o1',
          status: 'SUCCEEDED',
          stripeTransferId: 'tr_1',
        },
      ];
      orders[0].payoutStatus = 'TRANSFERRED';
      await deliver({
        id: 'evt_1',
        type: 'transfer.reversed',
        data: { object: { id: 'tr_1', reversed: true } },
      }).expect(200);
      expect(transfers[0].status).toBe('REVERSED');
      // Not FAILED, which staff could approve and pay a second time.
      expect(orders[0].payoutStatus).toBe('CANCELLED');
      expect(audits.map((a) => a.action)).toContain('payout.transfer_reversed');
    });

    it('holds the payout when a customer opens a dispute', async () => {
      orders[0].payoutStatus = 'ELIGIBLE';
      payments[0] = {
        ...payments[0],
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_1',
      };
      await deliver({
        id: 'evt_1',
        type: 'charge.dispute.created',
        data: { object: { id: 'dp_1', payment_intent: 'pi_1' } },
      }).expect(200);
      // Kept apart from reported problems, so "Problem settled" cannot release it.
      expect(orders[0]).toMatchObject({
        payoutStatus: 'NOT_ELIGIBLE',
        disputeStatus: 'OPEN',
      });
    });

    it.each([
      ['won', 'WON', 'ELIGIBLE'],
      ['lost', 'LOST', 'CANCELLED'],
    ])('settles a dispute that is %s', async (status, result, payout) => {
      orders[0] = {
        ...orders[0],
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        payoutStatus: 'ELIGIBLE',
        customerConfirmedAt: new Date(),
        problemReportedAt: null,
      };
      payments[0] = {
        ...payments[0],
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_1',
      };
      const event = (id: string, type: string, extra = {}) =>
        deliver({
          id,
          type,
          data: { object: { id: 'dp_1', payment_intent: 'pi_1', ...extra } },
        }).expect(200);
      await event('evt_1', 'charge.dispute.created');
      expect(orders[0]).toMatchObject({
        disputeStatus: 'OPEN',
        payoutStatus: 'NOT_ELIGIBLE',
      });
      await event('evt_2', 'charge.dispute.closed', { status });
      // A late copy of the first event must not reopen it.
      await event('evt_3', 'charge.dispute.created');
      expect(orders[0]).toMatchObject({
        disputeStatus: result,
        payoutStatus: payout,
      });
    });

    it('records a failed bank payout for a restaurant', async () => {
      await deliver(
        {
          id: 'evt_1',
          type: 'payout.failed',
          account: 'acct_1',
          data: { object: { id: 'po_1' } },
        },
        { path: '/webhooks/stripe/connect', secret: CONNECT_SECRET },
      ).expect(200);
      expect(audits.map((a) => a.action)).toContain(
        'restaurant.bank_payout_failed',
      );
    });
  });
});
