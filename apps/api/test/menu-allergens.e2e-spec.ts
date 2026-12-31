import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { ALLERGEN_CODES } from './../src/common/allergens.js';
import {
  ITEM_NOT_FOUND_MESSAGE,
  MENU_NOT_APPROVED_MESSAGE,
  MENU_NO_RESTAURANT_MESSAGE,
} from './../src/my-restaurant/menu.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let restaurants: Row[] = [];
let items: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let lastCategorySelect: Row | null = null;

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
  },
  menuCategory: {
    findMany: async ({ select }: { select?: Row }) => {
      lastCategorySelect = select ?? null;
      return [];
    },
  },
  menuItem: {
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = items.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const matching = items.filter((row) => matchesWhere(row, where));
      for (const row of matching) Object.assign(row, data);
      return { count: matching.length };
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
  // Like the real thing: if the work fails, everything it changed is undone.
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const itemsBefore = items.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      items = itemsBefore;
      audits = auditsBefore;
      throw error;
    }
  },
};

function addItem(restaurantId: string, overrides: Row = {}): Row {
  const row: Row = {
    id: randomUUID(),
    restaurantId,
    categoryId: randomUUID(),
    name: 'Jollof rice',
    description: null,
    priceInPence: 850,
    availability: 'AVAILABLE',
    allergens: [],
    allergensConfirmedAt: null,
    ...overrides,
  };
  items.push(row);
  return row;
}

describe('Dish allergens (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/restaurant/menu';
  const allergensUrl = (id: string) => `${BASE}/items/${id}/allergens`;

  beforeEach(async () => {
    restaurants = [
      { id: 'rest-a', ownerId: 'user-a', status: 'APPROVED' },
      { id: 'rest-b', ownerId: 'user-b', status: 'APPROVED' },
      { id: 'rest-state', ownerId: 'user-state', status: 'APPROVED' },
    ];
    items = [];
    audits = [];
    failNextAudit = false;
    lastCategorySelect = null;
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

  it('refuses to set allergens when nobody is logged in, and changes nothing', async () => {
    const item = addItem('rest-a');

    await server().put(allergensUrl(item.id)).send({ allergens: ['MILK'] }).expect(401);

    expect(items[0].allergens).toEqual([]);
    expect(items[0].allergensConfirmedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('says there is no restaurant when the user has none', async () => {
    const res = await as(server().put(allergensUrl(randomUUID())), 'token-none')
      .send({ allergens: [] })
      .expect(404);

    expect(res.body.message).toBe(MENU_NO_RESTAURANT_MESSAGE);
  });

  it('refuses unless the restaurant is approved', async () => {
    const item = addItem('rest-state');

    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED']) {
      restaurants[2].status = status;

      const res = await as(server().put(allergensUrl(item.id)), 'token-state')
        .send({ allergens: ['MILK'] })
        .expect(409);
      expect(res.body.message).toBe(MENU_NOT_APPROVED_MESSAGE);
    }

    expect(items[0].allergensConfirmedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('sets the allergens in list order, marks the dish confirmed, and logs the codes', async () => {
    const item = addItem('rest-a');

    const res = await as(server().put(allergensUrl(item.id)))
      .send({ allergens: ['SESAME', 'CELERY'] })
      .expect(200);

    expect(res.body.item.allergens).toEqual(['CELERY', 'SESAME']);
    expect(res.body.item.allergensConfirmedAt).not.toBeNull();
    expect(items[0].allergens).toEqual(['CELERY', 'SESAME']);
    expect(items[0].allergensConfirmedAt).toBeInstanceOf(Date);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'menu.item_allergens_confirmed',
      targetType: 'menu_item',
      targetId: item.id,
      metadata: { restaurantId: 'rest-a', count: 2, allergens: 'CELERY,SESAME' },
    });
    expect(JSON.stringify(audits[0].metadata)).not.toContain('Jollof');
    expect(JSON.stringify(audits[0].metadata)).not.toContain('850');
  });

  it('treats an empty list as "none of the 14", confirms the dish, and logs only the count', async () => {
    const item = addItem('rest-a');

    const res = await as(server().put(allergensUrl(item.id))).send({ allergens: [] }).expect(200);

    expect(res.body.item.allergens).toEqual([]);
    expect(res.body.item.allergensConfirmedAt).not.toBeNull();
    expect(items[0].allergensConfirmedAt).toBeInstanceOf(Date);
    expect(audits[0].metadata).toEqual({ restaurantId: 'rest-a', count: 0 });
  });

  it('replaces an earlier answer and updates the confirmation time', async () => {
    const earlier = new Date('2026-01-01T00:00:00.000Z');
    const item = addItem('rest-a', { allergens: ['MILK'], allergensConfirmedAt: earlier });

    await as(server().put(allergensUrl(item.id))).send({ allergens: ['EGGS'] }).expect(200);

    expect(items[0].allergens).toEqual(['EGGS']);
    expect(items[0].allergensConfirmedAt.getTime()).toBeGreaterThan(earlier.getTime());
  });

  it('leaves the dish name, price and availability alone', async () => {
    const item = addItem('rest-a');

    await as(server().put(allergensUrl(item.id))).send({ allergens: ['FISH'] }).expect(200);

    expect(items[0]).toMatchObject({
      name: 'Jollof rice',
      priceInPence: 850,
      availability: 'AVAILABLE',
    });
  });

  it('rejects bad bodies and changes nothing', async () => {
    const item = addItem('rest-a');
    const bad: Row[] = [
      {},
      { allergens: null },
      { allergens: 'MILK' },
      { allergens: ['milk'] },
      { allergens: ['NUTS'] },
      { allergens: ['MILK', 'MILK'] },
      { allergens: [5] },
      { allergens: [], status: 'APPROVED' },
      { allergens: [], restaurantId: 'rest-b' },
      { allergens: [...ALLERGEN_CODES, 'MILK'] },
    ];

    for (const body of bad) {
      await as(server().put(allergensUrl(item.id))).send(body).expect(400);
    }

    expect(items[0].allergens).toEqual([]);
    expect(items[0].allergensConfirmedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it("keeps another restaurant's dish untouchable, with the same 404 as a missing one", async () => {
    const theirs = addItem('rest-b', { name: 'Their dish' });

    const other = await as(server().put(allergensUrl(theirs.id)))
      .send({ allergens: ['MILK'] })
      .expect(404);
    const missing = await as(server().put(allergensUrl(randomUUID())))
      .send({ allergens: ['MILK'] })
      .expect(404);
    await as(server().put(allergensUrl('not-a-uuid'))).send({ allergens: [] }).expect(400);

    expect(other.body.message).toBe(ITEM_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(ITEM_NOT_FOUND_MESSAGE);
    expect(items[0].allergens).toEqual([]);
    expect(items[0].allergensConfirmedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('rolls the change back if the audit record cannot be written', async () => {
    const item = addItem('rest-a', { allergens: ['MILK'] });
    failNextAudit = true;

    const res = await as(server().put(allergensUrl(item.id))).send({ allergens: [] }).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(items[0].allergens).toEqual(['MILK']);
    expect(items[0].allergensConfirmedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('keeps allergens out of the normal create and edit endpoints', async () => {
    const item = addItem('rest-a');

    await as(server().post(`${BASE}/items`))
      .send({ categoryId: randomUUID(), name: 'Jollof', priceInPence: 850, allergens: ['MILK'] })
      .expect(400);
    await as(server().patch(`${BASE}/items/${item.id}`))
      .send({ allergens: ['MILK'] })
      .expect(400);
    await as(server().patch(`${BASE}/items/${item.id}`))
      .send({ allergensConfirmedAt: '2026-01-01T00:00:00.000Z' })
      .expect(400);

    expect(items[0].allergens).toEqual([]);
    expect(items[0].allergensConfirmedAt).toBeNull();
  });

  it("asks for each dish's allergen columns when the owner views the menu", async () => {
    await as(server().get(BASE)).expect(200);

    const dishColumns = lastCategorySelect?.items?.select;
    expect(dishColumns).toMatchObject({ allergens: true, allergensConfirmedAt: true });
  });
});