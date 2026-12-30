import { PAYMENT_PROVIDER } from '../src/payments/payment-provider.js';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { SESSION_COOKIE_NAME } from './../src/auth/session-cookie.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import {
  PAYOUT_GATEWAY,
  type PayoutGateway,
  type TransferRequest,
  type TransferResult,
} from './../src/payouts/payout-gateway.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let orders: Row[] = [];
let transfers: Row[] = [];
let approvals: Row[] = [];
let audits: Row[] = [];
let transferCalls: TransferRequest[] = [];
let nextResults: TransferResult[] = [];

const WHO: Record<string, Row> = {
  admin: {
    id: 'admin-1',
    roles: ['ADMIN'],
    firstName: 'Ada',
    lastName: 'Staff',
  },
  'owner-admin': {
    id: 'owner-1',
    roles: ['ADMIN'],
    firstName: 'Olu',
    lastName: 'Owner',
  },
  customer: {
    id: 'cust-1',
    roles: ['CUSTOMER'],
    firstName: 'Cy',
    lastName: 'Customer',
  },
};

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return (value as Row[]).some((w) => matches(row, w));
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
    }
    return row[key] === value;
  });

const live = (status: string) => status === 'PENDING' || status === 'SUCCEEDED';

const view = (order: Row) => {
  const mine = transfers
    .filter((t) => t.orderId === order.id)
    .sort((a, b) => b.n - a.n);
  const approved = approvals
    .filter((a) => a.orderId === order.id)
    .sort((a, b) => b.n - a.n);
  return {
    ...order,
    transfers: mine.slice(0, 1),
    refunds: [],
    payoutApprovals: approved.slice(0, 1).map((a) => ({
      ...a,
      employee: {
        firstName: WHO[a.who]!.firstName,
        lastName: WHO[a.who]!.lastName,
      },
    })),
  };
};

const prismaMock = {
  orderRefund: { count: async () => 0 },
  session: {
    findUnique: async ({ where }: { where: Row }) => {
      const key = Object.keys(WHO).find(
        (k) => hashToken(k) === where.tokenHash,
      );
      if (!key) return null;
      const who = WHO[key]!;
      return {
        id: key,
        expiresAt: new Date(Date.now() + 3_600_000),
        lastUsedAt: new Date(),
        user: {
          id: who.id,
          status: 'ACTIVE',
          roles: who.roles.map((role: string) => ({ role })),
        },
      };
    },
    update: async () => ({}),
  },
  order: {
    findUnique: async ({ where }: { where: Row }) => {
      const found = orders.find((o) => o.reference === where.reference);
      return found ? view(found) : null;
    },
    findMany: async ({ where }: { where: Row }) =>
      orders.filter((o) => matches(o, where)).map(view),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = orders.filter((o) => matches(o, where));
      found.forEach((o) => Object.assign(o, data));
      return { count: found.length };
    },
  },
  restaurant: { findUniqueOrThrow: async () => ({ id: 'rest-1' }) },
  transfer: {
    count: async ({ where }: { where: Row }) =>
      transfers.filter((t) => t.orderId === where.orderId).length,
    create: async ({ data }: { data: Row }) => {
      // Behaves like the database's one-live-transfer-per-order index.
      if (transfers.some((t) => t.orderId === data.orderId && live(t.status))) {
        throw Object.assign(new Error('duplicate'), { code: 'P2002' });
      }
      const row = {
        id: `t${transfers.length + 1}`,
        n: transfers.length + 1,
        stripeTransferId: null,
        failureReason: null,
        ...data,
      };
      transfers.push(row);
      return row;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = transfers.filter((t) => matches(t, where));
      found.forEach((t) => Object.assign(t, data));
      return { count: found.length };
    },
  },
  payoutApproval: {
    create: async ({ data }: { data: Row }) => {
      const who = Object.keys(WHO).find((k) => WHO[k]!.id === data.employeeId)!;
      approvals.push({
        n: approvals.length + 1,
        who,
        approvedAt: new Date(),
        ...data,
      });
      return data;
    },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      audits.push(data);
      return data;
    },
  },
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const snapshot = [
      orders.map((o) => ({ ...o })),
      transfers.map((t) => ({ ...t })),
      [...approvals],
      [...audits],
    ] as const;
    try {
      return await work(prismaMock);
    } catch (error) {
      orders = snapshot[0] as Row[];
      transfers = snapshot[1] as Row[];
      approvals = snapshot[2] as Row[];
      audits = snapshot[3] as Row[];
      throw error;
    }
  },
};

let disputed = false;
const provider = {
  name: 'stripe',
  inspectPayment: async () => ({ orderId: 'o1', disputed }),
};

const gateway: PayoutGateway = {
  reverseTransfer: async () => ({ ok: true, transferId: 'trr_1' }),
  createTransfer: async (input) => {
    transferCalls.push(input);
    return (
      nextResults.shift() ?? {
        ok: true,
        transferId: `tr_${transferCalls.length}`,
      }
    );
  },
};

describe('Payout approval (e2e)', () => {
  let app: INestApplication<App>;

  const send = (method: 'get' | 'post', path: string, who: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${who}`);
  const approve = (who = 'admin') =>
    send('post', '/admin/payouts/SF-AAAAAAAA/approve', who);

  async function start(gatewayValue: PayoutGateway | null = gateway) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue(provider)
      .overrideProvider(PAYOUT_GATEWAY)
      .useValue(gatewayValue)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  }

  beforeEach(() => {
    Logger.overrideLogger(false);
    transfers = [];
    approvals = [];
    audits = [];
    transferCalls = [];
    disputed = false;
    nextResults = [];
    orders = [
      {
        id: 'o1',
        reference: 'SF-AAAAAAAA',
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        payoutStatus: 'ELIGIBLE',
        currency: 'GBP',
        customerName: 'Cy Customer',
        subtotalInPence: 2000,
        deliveryFeeInPence: 250,
        commissionBasisPoints: 1000,
        commissionInPence: 200,
        restaurantEarningsInPence: 2050,
        customerConfirmedAt: new Date(),
        completedAt: new Date(),
        problemReportedAt: null,
        problemNote: null,
        placedAt: new Date(),
        createdAt: new Date(),
        restaurant: {
          name: 'Mama Put',
          ownerId: 'owner-1',
          stripeConnectedAccountId: 'acct_1UoOgpIDRDoNPO9v',
          stripeAccountStatus: 'ACTIVE',
        },
        payments: [{ stripePaymentIntentId: 'pi_1' }],
      },
    ];
  });
  afterEach(() => app.close());

  it('pays nothing when Stripe shows a dispute we had not heard about', async () => {
    disputed = true;
    await start();
    const res = await send(
      'post',
      '/admin/payouts/SF-AAAAAAAA/approve',
      'admin',
    ).expect(409);
    expect(res.body.error).toBe('DISPUTE_OPEN');
    expect(transferCalls).toHaveLength(0);
  });

  it('lets only an administrator in', async () => {
    await start();
    await request(app.getHttpServer()).get('/admin/payouts').expect(401);
    await send('get', '/admin/payouts', 'customer').expect(403);
    await send('post', '/admin/payouts/SF-AAAAAAAA/refund', 'customer').expect(
      403,
    );
    await send('post', '/admin/payouts/SF-AAAAAAAA/approve', 'customer').expect(
      403,
    );
    expect(transferCalls).toHaveLength(0);
  });

  it('lists payouts with their details and never the full Stripe account id', async () => {
    await start();
    const res = await send(
      'get',
      '/admin/payouts?tab=awaiting_approval',
      'admin',
    ).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      reference: 'SF-AAAAAAAA',
      restaurantName: 'Mama Put',
      foodSubtotalInPence: 2000,
      commissionPercent: 10,
      platformCommissionInPence: 200,
      restaurantEarningsInPence: 2050,
      connectedAccount: 'acct_…PO9v',
      canApprove: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('1UoOgpIDRDoNPO9v');
    await send('get', '/admin/payouts?tab=nonsense', 'admin').expect(400);
  });

  it('pays the stored amount to the restaurant, records who approved, and only once', async () => {
    await start();
    // Anything the browser sends is ignored: the amount is the one saved with the order.
    const res = await approve().send({ amountInPence: 1 }).expect(200);
    expect(transferCalls).toEqual([
      {
        amountInPence: 2050,
        currency: 'GBP',
        destinationAccountId: 'acct_1UoOgpIDRDoNPO9v',
        orderReference: 'SF-AAAAAAAA',
        orderId: 'o1',
        paymentIntentId: 'pi_1',
        idempotencyKey: 'transfer-o1-1',
      },
    ]);
    expect(orders[0].payoutStatus).toBe('TRANSFERRED');
    expect(transfers[0]).toMatchObject({
      status: 'SUCCEEDED',
      stripeTransferId: 'tr_1',
      amountInPence: 2050,
    });
    expect(approvals).toEqual([
      expect.objectContaining({ employeeId: 'admin-1', status: 'APPROVED' }),
    ]);
    expect(res.body.approval.approvedBy).toBe('Ada Staff');
    expect(audits.map((a) => a.action)).toEqual([
      'payout.approved',
      'payout.transferred',
    ]);

    const again = await approve().expect(409);
    expect(again.body.error).toBe('ALREADY_TRANSFERRED');
    expect(transferCalls).toHaveLength(1);
  });

  it('makes one transfer when two people press Approve at the same moment', async () => {
    await start();
    const results = await Promise.all([approve(), approve()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(transferCalls).toHaveLength(1);
    expect(transfers).toHaveLength(1);
  });

  it.each([
    [
      'the customer has not confirmed',
      { payoutStatus: 'NOT_ELIGIBLE' },
      'NOT_ELIGIBLE',
    ],
    [
      'a problem was reported',
      { problemReportedAt: new Date(), problemNote: 'cold' },
      'PROBLEM_OPEN',
    ],
    [
      'the restaurant has not completed it',
      { status: 'PREPARING' },
      'ORDER_NOT_COMPLETED',
    ],
    ['it was refunded', { paymentStatus: 'REFUNDED' }, 'NOT_PAID'],
    ['it was cancelled', { payoutStatus: 'CANCELLED' }, 'NOT_ELIGIBLE'],
    [
      'there is nothing to pay',
      { restaurantEarningsInPence: 0 },
      'NOTHING_TO_PAY',
    ],
  ])('refuses and sends nothing when %s', async (_name, change, code) => {
    await start();
    Object.assign(orders[0], change);
    expect((await approve().expect(409)).body.error).toBe(code);
    expect(transferCalls).toHaveLength(0);
    expect(transfers).toHaveLength(0);
  });

  it('refuses a restaurant whose Stripe account is not ready', async () => {
    await start();
    orders[0].restaurant.stripeAccountStatus = 'RESTRICTED';
    expect((await approve().expect(409)).body.error).toBe('ACCOUNT_NOT_READY');
    orders[0].restaurant = {
      ...orders[0].restaurant,
      stripeConnectedAccountId: null,
    };
    await approve().expect(409);
    expect(transferCalls).toHaveLength(0);
  });

  it('never lets an administrator pay their own restaurant', async () => {
    await start();
    expect((await approve('owner-admin').expect(409)).body.error).toBe(
      'SELF_APPROVAL',
    );
    expect(transferCalls).toHaveLength(0);
  });

  it('says payouts are unavailable when Stripe is not set up', async () => {
    await start(null);
    expect((await approve().expect(503)).body.error).toBe(
      'PAYOUTS_NOT_CONFIGURED',
    );
  });

  it('records a refusal by Stripe, and lets staff try again with a new key', async () => {
    await start();
    nextResults = [
      { ok: false, definitive: true, message: 'No such destination' },
    ];
    expect((await approve().expect(502)).body.error).toBe('TRANSFER_FAILED');
    expect(orders[0].payoutStatus).toBe('FAILED');
    expect(transfers[0]).toMatchObject({
      status: 'FAILED',
      failureReason: 'No such destination',
    });

    await approve().expect(200);
    expect(transferCalls.map((c) => c.idempotencyKey)).toEqual([
      'transfer-o1-1',
      'transfer-o1-2',
    ]);
    expect(orders[0].payoutStatus).toBe('TRANSFERRED');
    expect(transfers.filter((t) => t.status === 'SUCCEEDED')).toHaveLength(1);
  });

  it('carries on safely with the SAME key when Stripe does not answer', async () => {
    await start();
    nextResults = [{ ok: false, definitive: false, message: 'timeout' }];
    expect((await approve().expect(503)).body.error).toBe(
      'TRANSFER_UNCONFIRMED',
    );
    expect(orders[0].payoutStatus).toBe('APPROVED');
    expect(transfers[0].status).toBe('PENDING');

    await approve().expect(200);
    expect(transferCalls.map((c) => c.idempotencyKey)).toEqual([
      'transfer-o1-1',
      'transfer-o1-1',
    ]);
    expect(transfers).toHaveLength(1);
    expect(approvals).toHaveLength(1);
    expect(orders[0].payoutStatus).toBe('TRANSFERRED');
  });

  it('lets staff clear a reported problem, with a note, and then approve', async () => {
    await start();
    Object.assign(orders[0], {
      problemReportedAt: new Date(),
      problemNote: 'Late',
    });
    await send('post', '/admin/payouts/SF-AAAAAAAA/clear-problem', 'admin')
      .send({})
      .expect(400);
    await send('post', '/admin/payouts/SF-AAAAAAAA/clear-problem', 'admin')
      .send({ note: 'Refunded the delivery fee by hand' })
      .expect(200);
    expect(audits.map((a) => a.action)).toContain('payout.problem_cleared');
    await approve().expect(200);
  });
});
