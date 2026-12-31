import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  ORDERING_CHANGED_MESSAGE,
  ORDERING_NOT_APPROVED_MESSAGE,
  ORDERING_NO_CHANGES_MESSAGE,
  ORDERING_NO_RESTAURANT_MESSAGE,
} from './../src/my-restaurant/ordering-settings.service.js';
import {
  BOTH_OFF_MESSAGE,
  DELIVERY_NEEDS_AREA_MESSAGE,
} from './../src/orders/ordering-rules.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let restaurants: Row[] = [];
let hours: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let beforeUpdateMany: (() => void) | null = null;
// Changes made "by someone else" at the same moment. Rolling back OUR transaction must not undo them.
let externalChanges: Array<() => void> = [];

const tokenOwner: Record<string, string> = {
  'token-a': 'user-a',
  'token-b': 'user-b',
  'token-none': 'user-none',
  'token-state': 'user-state',
};

function sessionUser(id: string): Row {
  return {
    id,
    email: `${id}@example.com`,
    firstName: id,
    lastName: 'Test',
    passwordHash: '$argon2id$never-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }],
  };
}

const matchesWhere = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) => row[key] === value);

// Keeps only the columns named in "select", like the database does.
const pick = (row: Row, select?: Row): Row =>
  select
    ? Object.fromEntries(
        Object.entries(select)
          .filter(([, on]) => on)
          .map(([key]) => [key, row[key]]),
      )
    : { ...row };

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: { tokenHash: string } }) => {
      const token = Object.keys(tokenOwner).find(
        (candidate) => hashToken(candidate) === where.tokenHash,
      );
      return token
        ? {
            id: `session-${token}`,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            lastUsedAt: new Date(),
            user: sessionUser(tokenOwner[token]),
          }
        : null;
    },
    update: async () => ({}),
    deleteMany: async () => ({ count: 0 }),
  },
  restaurant: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = restaurants.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    findUniqueOrThrow: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = restaurants.find((row) => matchesWhere(row, where));
      if (!found) throw new Error('Record not found');
      return pick(found, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (beforeUpdateMany) {
        const hook = beforeUpdateMany;
        beforeUpdateMany = null;
        hook();
        externalChanges.push(hook);
      }
      const matching = restaurants.filter((row) => matchesWhere(row, where));
      for (const row of matching) Object.assign(row, data);
      return { count: matching.length };
    },
  },
  restaurantOpeningHours: {
    findMany: async ({ where, select }: { where: Row; select?: Row }) =>
      hours
        .filter((row) => matchesWhere(row, where))
        .sort((a, b) => a.weekday - b.weekday || a.opensAtMinute - b.opensAtMinute)
        .map((row) => pick(row, select)),
    deleteMany: async ({ where }: { where: Row }) => {
      const before = hours.length;
      hours = hours.filter((row) => !matchesWhere(row, where));
      return { count: before - hours.length };
    },
    createMany: async ({ data }: { data: Row[] }) => {
      for (const row of data) hours.push({ id: randomUUID(), ...row });
      return { count: data.length };
    },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      if (failNextAudit) {
        failNextAudit = false;
        throw new Error('audit unavailable');
      }
      audits.push(data);
      return data;
    },
  },
  // Like the real thing: if the work fails, everything it changed is undone,
  // but changes other people already committed stay.
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const restaurantsBefore = restaurants.map((row) => ({ ...row }));
    const hoursBefore = hours.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      restaurants = restaurantsBefore;
      hours = hoursBefore;
      audits = auditsBefore;
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

const defaultSettings = () => ({
  acceptsCollection: true,
  acceptsDelivery: false,
  deliveryFeeInPence: 0,
  minimumOrderInPence: 0,
  deliveryPostcodeAreas: [] as string[],
  prepTimeMinutes: 20,
  ordersPaused: false,
});

function addHours(
  restaurantId: string,
  weekday: number,
  opensAtMinute: number,
  closesAtMinute: number,
): Row {
  const row: Row = { id: randomUUID(), restaurantId, weekday, opensAtMinute, closesAtMinute };
  hours.push(row);
  return row;
}

describe('Restaurant ordering settings and opening hours (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  const ORDERING = '/me/restaurant/ordering';
  const HOURS = '/me/restaurant/opening-hours';

  beforeEach(async () => {
    restaurants = [
      { id: 'rest-a', ownerId: 'user-a', status: 'APPROVED', ...defaultSettings() },
      { id: 'rest-b', ownerId: 'user-b', status: 'APPROVED', ...defaultSettings() },
      { id: 'rest-state', ownerId: 'user-state', status: 'APPROVED', ...defaultSettings() },
    ];
    hours = [];
    audits = [];
    failNextAudit = false;
    beforeUpdateMany = null;
    externalChanges = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    // A fresh app per test means fresh rate-limit counters per test.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  const server = () => request(app.getHttpServer());
  const as = (call: request.Test, token = 'token-a') =>
    call.set('Cookie', `salekfeg_session=${token}`);

  it('refuses every endpoint when nobody is logged in', async () => {
    await server().get(ORDERING).expect(401);
    await server().patch(ORDERING).send({ ordersPaused: true }).expect(401);
    await server().get(HOURS).expect(401);
    await server().put(HOURS).send({ periods: [] }).expect(401);

    expect(restaurants[0].ordersPaused).toBe(false);
    expect(audits).toHaveLength(0);
  });

  it('says there is no restaurant when the user has none, and changes nothing', async () => {
    const get = await as(server().get(ORDERING), 'token-none').expect(404);
    expect(get.body.message).toBe(ORDERING_NO_RESTAURANT_MESSAGE);
    await as(server().patch(ORDERING), 'token-none').send({ ordersPaused: true }).expect(404);
    await as(server().get(HOURS), 'token-none').expect(404);
    await as(server().put(HOURS), 'token-none').send({ periods: [] }).expect(404);

    expect(audits).toHaveLength(0);
  });

  it('refuses everything unless the restaurant is approved', async () => {
    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED']) {
      restaurants[2].status = status;

      const get = await as(server().get(ORDERING), 'token-state').expect(409);
      expect(get.body.message).toBe(ORDERING_NOT_APPROVED_MESSAGE);
      await as(server().patch(ORDERING), 'token-state').send({ ordersPaused: true }).expect(409);
      await as(server().get(HOURS), 'token-state').expect(409);
      await as(server().put(HOURS), 'token-state').send({ periods: [] }).expect(409);
    }

    expect(restaurants[2].ordersPaused).toBe(false);
    expect(audits).toHaveLength(0);
  });

  it('shows the settings of a new restaurant, and nothing else', async () => {
    const res = await as(server().get(ORDERING)).expect(200);

    expect(res.body).toEqual({ ordering: defaultSettings() });
    expect(JSON.stringify(res.body)).not.toContain('ownerId');
    expect(JSON.stringify(res.body)).not.toContain('status');
  });

  it('changes some settings and logs the field names but never the values', async () => {
    const res = await as(server().patch(ORDERING))
      .send({
        acceptsDelivery: true,
        deliveryFeeInPence: 350,
        minimumOrderInPence: 1500,
        deliveryPostcodeAreas: ['M1'],
      })
      .expect(200);

    expect(res.body.ordering).toEqual({
      ...defaultSettings(),
      acceptsDelivery: true,
      deliveryFeeInPence: 350,
      minimumOrderInPence: 1500,
      deliveryPostcodeAreas: ['M1'],
    });
    expect(restaurants[0].deliveryFeeInPence).toBe(350);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.ordering_updated',
      targetType: 'restaurant',
      targetId: 'rest-a',
      metadata: {
        fields: 'acceptsDelivery,deliveryFeeInPence,minimumOrderInPence,deliveryPostcodeAreas',
      },
    });
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('350');
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('1500');
  });

  it('cleans up delivery postcode areas: capitals, spaces, blanks and repeats', async () => {
    const res = await as(server().patch(ORDERING))
      .send({
        acceptsDelivery: true,
        deliveryPostcodeAreas: [' m1', 'M 2', 'm1', 'sw1a', '  '],
      })
      .expect(200);

    expect(res.body.ordering.deliveryPostcodeAreas).toEqual(['M1', 'M2', 'SW1A']);
  });

  it('rejects extra fields such as status, ownerId and restaurantId, and changes nothing', async () => {
    for (const extra of [
      { status: 'APPROVED' },
      { ownerId: 'user-b' },
      { restaurantId: 'rest-b' },
      { id: 'x' },
      { slug: 'x' },
      { ordersPaused: true, status: 'SUSPENDED' },
    ]) {
      await as(server().patch(ORDERING)).send(extra).expect(400);
    }

    expect(restaurants[0]).toMatchObject({ ...defaultSettings(), status: 'APPROVED', ownerId: 'user-a' });
    expect(audits).toHaveLength(0);
  });

  it('rejects bad values and changes nothing', async () => {
    const manyAreas = Array.from({ length: 31 }, (_, index) => `M${index + 1}`);
    const bad: Row[] = [
      { deliveryFeeInPence: -1 },
      { deliveryFeeInPence: 5001 },
      { deliveryFeeInPence: 3.5 },
      { deliveryFeeInPence: '300' },
      { deliveryFeeInPence: null },
      { minimumOrderInPence: 50_001 },
      { minimumOrderInPence: -5 },
      { prepTimeMinutes: 4 },
      { prepTimeMinutes: 181 },
      { prepTimeMinutes: '20' },
      { acceptsDelivery: 'yes' },
      { acceptsCollection: null },
      { ordersPaused: 1 },
      { deliveryPostcodeAreas: 'M1' },
      { deliveryPostcodeAreas: ['M1 1AA'] },
      { deliveryPostcodeAreas: ['<script>'] },
      { deliveryPostcodeAreas: [123] },
      { deliveryPostcodeAreas: manyAreas },
    ];

    for (const body of bad) {
      await as(server().patch(ORDERING)).send(body).expect(400);
    }

    expect(restaurants[0]).toMatchObject(defaultSettings());
    expect(audits).toHaveLength(0);
  });

  it('accepts the smallest and the largest allowed values', async () => {
    await as(server().patch(ORDERING))
      .send({ deliveryFeeInPence: 0, minimumOrderInPence: 0, prepTimeMinutes: 5 })
      .expect(200);
    expect(restaurants[0]).toMatchObject({ deliveryFeeInPence: 0, prepTimeMinutes: 5 });

    const thirtyAreas = Array.from({ length: 30 }, (_, index) => `M${index + 1}`);
    await as(server().patch(ORDERING))
      .send({
        deliveryFeeInPence: 5000,
        minimumOrderInPence: 50_000,
        prepTimeMinutes: 180,
        acceptsDelivery: true,
        deliveryPostcodeAreas: thirtyAreas,
      })
      .expect(200);
    expect(restaurants[0]).toMatchObject({
      deliveryFeeInPence: 5000,
      minimumOrderInPence: 50_000,
      prepTimeMinutes: 180,
    });
    expect(restaurants[0].deliveryPostcodeAreas).toHaveLength(30);
  });

  it('refuses an empty change', async () => {
    const res = await as(server().patch(ORDERING)).send({}).expect(400);

    expect(res.body.message).toBe(ORDERING_NO_CHANGES_MESSAGE);
    expect(audits).toHaveLength(0);
  });

  it('refuses turning delivery on without a delivery area, but accepts it when areas come in the same request', async () => {
    const refused = await as(server().patch(ORDERING)).send({ acceptsDelivery: true }).expect(400);

    expect(refused.body.message).toEqual([DELIVERY_NEEDS_AREA_MESSAGE]);
    expect(restaurants[0].acceptsDelivery).toBe(false);
    expect(audits).toHaveLength(0);

    await as(server().patch(ORDERING))
      .send({ acceptsDelivery: true, deliveryPostcodeAreas: ['m1'] })
      .expect(200);

    expect(restaurants[0]).toMatchObject({ acceptsDelivery: true, deliveryPostcodeAreas: ['M1'] });
  });

  it('refuses turning both collection and delivery off', async () => {
    const res = await as(server().patch(ORDERING)).send({ acceptsCollection: false }).expect(400);

    expect(res.body.message).toEqual([BOTH_OFF_MESSAGE]);
    expect(restaurants[0].acceptsCollection).toBe(true);
  });

  it('refuses removing the last delivery area while delivery is on, but allows it when delivery is turned off too', async () => {
    Object.assign(restaurants[0], { acceptsDelivery: true, deliveryPostcodeAreas: ['M1'] });

    const refused = await as(server().patch(ORDERING)).send({ deliveryPostcodeAreas: [] }).expect(400);
    expect(refused.body.message).toEqual([DELIVERY_NEEDS_AREA_MESSAGE]);
    expect(restaurants[0].deliveryPostcodeAreas).toEqual(['M1']);

    await as(server().patch(ORDERING))
      .send({ acceptsDelivery: false, deliveryPostcodeAreas: [] })
      .expect(200);
    expect(restaurants[0]).toMatchObject({ acceptsDelivery: false, deliveryPostcodeAreas: [] });
  });

  it('lets the owner pause and resume orders', async () => {
    const paused = await as(server().patch(ORDERING)).send({ ordersPaused: true }).expect(200);
    expect(paused.body.ordering.ordersPaused).toBe(true);
    expect(audits[0]).toMatchObject({ metadata: { fields: 'ordersPaused' } });

    const resumed = await as(server().patch(ORDERING)).send({ ordersPaused: false }).expect(200);
    expect(resumed.body.ordering.ordersPaused).toBe(false);
    expect(restaurants[0].ordersPaused).toBe(false);
  });

  it("keeps one restaurant's settings away from another's", async () => {
    await as(server().patch(ORDERING)).send({ prepTimeMinutes: 45 }).expect(200);

    expect(restaurants[0].prepTimeMinutes).toBe(45);
    expect(restaurants[1].prepTimeMinutes).toBe(20);

    const seenByB = await as(server().get(ORDERING), 'token-b').expect(200);
    expect(seenByB.body.ordering.prepTimeMinutes).toBe(20);
  });

  it('does not overwrite a change made at the same moment', async () => {
    beforeUpdateMany = () => {
      restaurants[0].status = 'SUSPENDED';
    };

    const res = await as(server().patch(ORDERING)).send({ prepTimeMinutes: 45 }).expect(409);

    expect(res.body.message).toBe(ORDERING_CHANGED_MESSAGE);
    expect(restaurants[0].status).toBe('SUSPENDED');
    expect(restaurants[0].prepTimeMinutes).toBe(20);
    expect(audits).toHaveLength(0);
  });

  it('rolls the settings change back if the audit record cannot be written', async () => {
    failNextAudit = true;

    const res = await as(server().patch(ORDERING)).send({ prepTimeMinutes: 45 }).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(restaurants[0].prepTimeMinutes).toBe(20);
    expect(audits).toHaveLength(0);
  });

  it('shows an empty week when no opening hours are set', async () => {
    const res = await as(server().get(HOURS)).expect(200);

    expect(res.body).toEqual({ periods: [] });
  });

  it("shows the opening hours in order, with only this restaurant's periods and no ids", async () => {
    addHours('rest-a', 2, 600, 700);
    addHours('rest-a', 1, 1020, 1320);
    addHours('rest-a', 1, 660, 840);
    addHours('rest-b', 1, 0, 100);

    const res = await as(server().get(HOURS)).expect(200);

    expect(res.body.periods).toEqual([
      { weekday: 1, opensAtMinute: 660, closesAtMinute: 840 },
      { weekday: 1, opensAtMinute: 1020, closesAtMinute: 1320 },
      { weekday: 2, opensAtMinute: 600, closesAtMinute: 700 },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('restaurantId');
  });

  it('replaces the whole week, leaves other restaurants alone, and logs only how many periods', async () => {
    addHours('rest-a', 3, 100, 200);
    addHours('rest-b', 1, 0, 100);

    const res = await as(server().put(HOURS))
      .send({
        periods: [
          { weekday: 2, opensAtMinute: 540, closesAtMinute: 1440 },
          { weekday: 1, opensAtMinute: 1020, closesAtMinute: 1320 },
          { weekday: 1, opensAtMinute: 660, closesAtMinute: 840 },
        ],
      })
      .expect(200);

    expect(res.body.periods).toEqual([
      { weekday: 1, opensAtMinute: 660, closesAtMinute: 840 },
      { weekday: 1, opensAtMinute: 1020, closesAtMinute: 1320 },
      { weekday: 2, opensAtMinute: 540, closesAtMinute: 1440 },
    ]);
    expect(hours.filter((row) => row.restaurantId === 'rest-a')).toHaveLength(3);
    expect(hours.some((row) => row.weekday === 3)).toBe(false);
    expect(hours.filter((row) => row.restaurantId === 'rest-b')).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.opening_hours_updated',
      targetId: 'rest-a',
      metadata: { periods: 3 },
    });
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('1020');
  });

  it('clears all opening hours when an empty list is sent', async () => {
    addHours('rest-a', 1, 660, 840);
    addHours('rest-a', 2, 660, 840);

    const res = await as(server().put(HOURS)).send({ periods: [] }).expect(200);

    expect(res.body).toEqual({ periods: [] });
    expect(hours).toHaveLength(0);
    expect(audits[0]).toMatchObject({ metadata: { periods: 0 } });
  });

  it('refuses overlapping periods and keeps the old hours', async () => {
    addHours('rest-a', 1, 660, 840);

    const res = await as(server().put(HOURS))
      .send({
        periods: [
          { weekday: 1, opensAtMinute: 660, closesAtMinute: 840 },
          { weekday: 1, opensAtMinute: 800, closesAtMinute: 1000 },
        ],
      })
      .expect(400);

    expect(res.body.message).toContain('Opening periods on the same day must not overlap.');
    expect(hours).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });

  it('refuses more than three periods in a day', async () => {
    const res = await as(server().put(HOURS))
      .send({
        periods: [
          { weekday: 1, opensAtMinute: 60, closesAtMinute: 120 },
          { weekday: 1, opensAtMinute: 180, closesAtMinute: 240 },
          { weekday: 1, opensAtMinute: 300, closesAtMinute: 360 },
          { weekday: 1, opensAtMinute: 420, closesAtMinute: 480 },
        ],
      })
      .expect(400);

    expect(res.body.message).toContain('Use at most 3 opening periods per day.');
    expect(hours).toHaveLength(0);
  });

  it('rejects bad periods, extra fields and a missing list, and changes nothing', async () => {
    addHours('rest-a', 1, 660, 840);
    const period = { weekday: 1, opensAtMinute: 600, closesAtMinute: 700 };
    const tooMany = Array.from({ length: 22 }, (_, index) => ({
      weekday: (index % 7) + 1,
      opensAtMinute: index * 10,
      closesAtMinute: index * 10 + 5,
    }));
    const bad: Row[] = [
      { periods: [{ ...period, weekday: 0 }] },
      { periods: [{ ...period, weekday: 8 }] },
      { periods: [{ ...period, weekday: 1.5 }] },
      { periods: [{ ...period, opensAtMinute: 1440 }] },
      { periods: [{ ...period, opensAtMinute: -1 }] },
      { periods: [{ ...period, closesAtMinute: 0 }] },
      { periods: [{ ...period, closesAtMinute: 1441 }] },
      { periods: [{ ...period, opensAtMinute: 700, closesAtMinute: 600 }] },
      { periods: [{ ...period, restaurantId: 'rest-b' }] },
      { periods: [{ weekday: 1, opensAtMinute: 600 }] },
      { periods: 'x' },
      { periods: tooMany },
      { periods: [], restaurantId: 'rest-b' },
      {},
    ];

    for (const body of bad) {
      await as(server().put(HOURS)).send(body).expect(400);
    }

    expect(hours).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });

  it('rolls the opening hours back if the audit record cannot be written', async () => {
    addHours('rest-a', 1, 660, 840);
    failNextAudit = true;

    await as(server().put(HOURS))
      .send({ periods: [{ weekday: 2, opensAtMinute: 540, closesAtMinute: 1020 }] })
      .expect(500);

    expect(hours).toHaveLength(1);
    expect(hours[0]).toMatchObject({ weekday: 1, opensAtMinute: 660, closesAtMinute: 840 });
    expect(audits).toHaveLength(0);
  });
});