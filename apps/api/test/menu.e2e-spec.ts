import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  CATEGORY_HAS_ITEMS_MESSAGE,
  CATEGORY_LIMIT_MESSAGE,
  CATEGORY_NOT_FOUND_MESSAGE,
  DUPLICATE_CATEGORY_MESSAGE,
  ITEM_LIMIT_MESSAGE,
  ITEM_NOT_FOUND_MESSAGE,
  MENU_NOT_APPROVED_MESSAGE,
  MENU_NO_RESTAURANT_MESSAGE,
  NO_CHANGES_MESSAGE,
} from './../src/my-restaurant/menu.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let restaurants: Row[] = [];
let categories: Row[] = [];
let items: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;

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

const bySortThenName = (a: Row, b: Row) =>
  (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
  String(a.name).localeCompare(String(b.name));

const uniqueError = () =>
  Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

// Keeps only the columns named in "select", like the database does.
function pick(row: Row, select?: Row): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const [key, value] of Object.entries(select)) {
    if (value === true) {
      out[key] = row[key];
    } else if (key === 'items') {
      out.items = items
        .filter((item) => item.categoryId === row.id)
        .sort(bySortThenName)
        .map((item) => pick(item, (value as { select: Row }).select));
    }
  }
  return out;
}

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
    findMany: async ({ where, select }: { where: Row; select?: Row }) =>
      categories
        .filter((row) => matchesWhere(row, where))
        .sort(bySortThenName)
        .map((row) => pick(row, select)),
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = categories.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    count: async ({ where }: { where: Row }) =>
      categories.filter((row) => matchesWhere(row, where)).length,
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      if (
        categories.some(
          (row) => row.restaurantId === data.restaurantId && row.name === data.name,
        )
      ) {
        throw uniqueError();
      }
      const row: Row = { id: randomUUID(), sortOrder: 0, ...data };
      categories.push(row);
      return pick(row, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const matching = categories.filter((row) => matchesWhere(row, where));
      for (const row of matching) {
        if (
          data.name !== undefined &&
          categories.some(
            (other) =>
              other.restaurantId === row.restaurantId &&
              other.name === data.name &&
              other.id !== row.id,
          )
        ) {
          throw uniqueError();
        }
        Object.assign(row, data);
      }
      return { count: matching.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const before = categories.length;
      categories = categories.filter((row) => !matchesWhere(row, where));
      return { count: before - categories.length };
    },
  },
  menuItem: {
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = items.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    count: async ({ where }: { where: Row }) =>
      items.filter((row) => matchesWhere(row, where)).length,
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      const row: Row = {
        id: randomUUID(),
        description: null,
        availability: 'AVAILABLE',
        imageUrl: null,
        sortOrder: 0,
        ...data,
      };
      items.push(row);
      return pick(row, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const matching = items.filter((row) => matchesWhere(row, where));
      for (const row of matching) Object.assign(row, data);
      return { count: matching.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const before = items.length;
      items = items.filter((row) => !matchesWhere(row, where));
      return { count: before - items.length };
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
    const categoriesBefore = categories.map((row) => ({ ...row }));
    const itemsBefore = items.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      categories = categoriesBefore;
      items = itemsBefore;
      audits = auditsBefore;
      throw error;
    }
  },
};

function addCategory(restaurantId: string, name: string, sortOrder = 0): Row {
  const row: Row = { id: randomUUID(), restaurantId, name, sortOrder };
  categories.push(row);
  return row;
}

function addItem(restaurantId: string, categoryId: string, overrides: Row = {}): Row {
  const row: Row = {
    id: randomUUID(),
    restaurantId,
    categoryId,
    name: 'Jollof rice',
    description: null,
    priceInPence: 850,
    availability: 'AVAILABLE',
    imageUrl: null,
    sortOrder: 0,
    ...overrides,
  };
  items.push(row);
  return row;
}

describe('Menu management (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/restaurant/menu';

  beforeEach(async () => {
    restaurants = [
      { id: 'rest-a', ownerId: 'user-a', status: 'APPROVED' },
      { id: 'rest-b', ownerId: 'user-b', status: 'APPROVED' },
      { id: 'rest-state', ownerId: 'user-state', status: 'APPROVED' },
    ];
    categories = [];
    items = [];
    audits = [];
    failNextAudit = false;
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
    const id = randomUUID();
    const calls = [
      () => server().get(BASE),
      () => server().post(`${BASE}/categories`).send({ name: 'Soups' }),
      () => server().patch(`${BASE}/categories/${id}`).send({ name: 'Soups' }),
      () => server().delete(`${BASE}/categories/${id}`),
      () => server().post(`${BASE}/items`).send({ categoryId: id, name: 'Jollof', priceInPence: 850 }),
      () => server().patch(`${BASE}/items/${id}`).send({ priceInPence: 900 }),
      () => server().delete(`${BASE}/items/${id}`),
    ];

    for (const call of calls) {
      await call().expect(401);
    }

    expect(categories).toHaveLength(0);
    expect(items).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('says there is no restaurant when the user has none, and creates nothing', async () => {
    const res = await as(server().get(BASE), 'token-none').expect(404);
    expect(res.body.message).toBe(MENU_NO_RESTAURANT_MESSAGE);

    await as(server().post(`${BASE}/categories`), 'token-none').send({ name: 'Soups' }).expect(404);
    expect(categories).toHaveLength(0);
  });

  it('refuses everything unless the restaurant is approved', async () => {
    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED']) {
      restaurants.find((row) => row.id === 'rest-state')!.status = status;

      const get = await as(server().get(BASE), 'token-state').expect(409);
      expect(get.body.message).toBe(MENU_NOT_APPROVED_MESSAGE);
      await as(server().post(`${BASE}/categories`), 'token-state').send({ name: 'Soups' }).expect(409);
    }

    expect(categories).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('shows the owner their whole menu, including hidden dishes and empty categories, and nobody else', async () => {
    const soups = addCategory('rest-a', 'Soups', 1);
    const rice = addCategory('rest-a', 'Rice', 0);
    addCategory('rest-a', 'Empty', 2);
    addItem('rest-a', rice.id, { name: 'Jollof rice' });
    addItem('rest-a', rice.id, { name: 'Hidden dish', availability: 'UNAVAILABLE', priceInPence: 100 });
    addItem('rest-a', soups.id, { name: 'Egusi', priceInPence: 1200 });
    const other = addCategory('rest-b', 'Other restaurant', 0);
    addItem('rest-b', other.id, { name: 'Other restaurant dish' });

    const res = await as(server().get(BASE)).expect(200);

    expect(res.body.categories.map((c: { name: string }) => c.name)).toEqual(['Rice', 'Soups', 'Empty']);
    const dishes = res.body.categories[0].items.map((i: { name: string }) => i.name);
    expect(dishes).toContain('Hidden dish');
    expect(res.body.categories[2].items).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain('Other restaurant');
    expect(JSON.stringify(res.body)).not.toContain('restaurantId');

    const seenByB = await as(server().get(BASE), 'token-b').expect(200);
    expect(seenByB.body.categories.map((c: { name: string }) => c.name)).toEqual(['Other restaurant']);
  });

  it('creates a category with the name trimmed, in the owner restaurant, and logs it', async () => {
    const res = await as(server().post(`${BASE}/categories`)).send({ name: '  Soups  ' }).expect(201);

    expect(res.body.category.name).toBe('Soups');
    expect(categories).toHaveLength(1);
    expect(categories[0].restaurantId).toBe('rest-a');
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'menu.category_created',
      targetType: 'menu_category',
      targetId: categories[0].id,
      metadata: { restaurantId: 'rest-a' },
    });
  });

  it('rejects extra fields and bad names on a category, and creates nothing', async () => {
    await as(server().post(`${BASE}/categories`)).send({ name: 'Soups', restaurantId: 'rest-b' }).expect(400);
    await as(server().post(`${BASE}/categories`)).send({ name: 'Soups', sortOrder: 3 }).expect(400);
    await as(server().post(`${BASE}/categories`)).send({ name: 'A' }).expect(400);
    await as(server().post(`${BASE}/categories`)).send({}).expect(400);

    expect(categories).toHaveLength(0);
  });

  it('refuses a duplicate category name in the same restaurant, but allows it in another', async () => {
    addCategory('rest-a', 'Soups');
    addCategory('rest-b', 'Starters');

    const duplicate = await as(server().post(`${BASE}/categories`)).send({ name: 'Soups' }).expect(409);
    expect(duplicate.body.message).toBe(DUPLICATE_CATEGORY_MESSAGE);
    expect(categories.filter((c) => c.restaurantId === 'rest-a')).toHaveLength(1);

    await as(server().post(`${BASE}/categories`)).send({ name: 'Starters' }).expect(201);
  });

  it('stops at 20 categories', async () => {
    for (let i = 1; i <= 20; i++) addCategory('rest-a', `Category ${i}`);

    const res = await as(server().post(`${BASE}/categories`)).send({ name: 'One too many' }).expect(409);

    expect(res.body.message).toBe(CATEGORY_LIMIT_MESSAGE);
    expect(categories).toHaveLength(20);
  });

  it('renames a category and logs the field name only', async () => {
    const category = addCategory('rest-a', 'Soups');

    const res = await as(server().patch(`${BASE}/categories/${category.id}`)).send({ name: 'Stews' }).expect(200);

    expect(res.body.category).toEqual({ id: category.id, name: 'Stews' });
    expect(categories[0].name).toBe('Stews');
    expect(audits[0]).toMatchObject({
      action: 'menu.category_updated',
      metadata: { restaurantId: 'rest-a', fields: 'name' },
    });
    expect(JSON.stringify(audits[0])).not.toContain('Stews');
  });

  it('refuses to rename to a taken name, with extra fields, or with nothing to change', async () => {
    const soups = addCategory('rest-a', 'Soups');
    addCategory('rest-a', 'Rice');

    const taken = await as(server().patch(`${BASE}/categories/${soups.id}`)).send({ name: 'Rice' }).expect(409);
    expect(taken.body.message).toBe(DUPLICATE_CATEGORY_MESSAGE);
    await as(server().patch(`${BASE}/categories/${soups.id}`)).send({ name: 'Stews', restaurantId: 'x' }).expect(400);
    await as(server().patch(`${BASE}/categories/${soups.id}`)).send({}).expect(400);

    expect(categories.find((c) => c.id === soups.id)!.name).toBe('Soups');
    expect(audits).toHaveLength(0);
  });

  it("keeps another restaurant's categories untouchable, with the same 404 as a missing one", async () => {
    const theirs = addCategory('rest-b', 'Their category');

    const rename = await as(server().patch(`${BASE}/categories/${theirs.id}`)).send({ name: 'Mine now' }).expect(404);
    const remove = await as(server().delete(`${BASE}/categories/${theirs.id}`)).expect(404);
    const missing = await as(server().delete(`${BASE}/categories/${randomUUID()}`)).expect(404);

    expect(rename.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(remove.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(categories.find((c) => c.id === theirs.id)!.name).toBe('Their category');
    expect(audits).toHaveLength(0);

    await as(server().delete(`${BASE}/categories/not-a-uuid`)).expect(400);
  });

  it('deletes an empty category and logs it', async () => {
    const category = addCategory('rest-a', 'Soups');

    await as(server().delete(`${BASE}/categories/${category.id}`)).expect(200);

    expect(categories).toHaveLength(0);
    expect(audits[0]).toMatchObject({
      action: 'menu.category_deleted',
      targetId: category.id,
    });
  });

  it('refuses to delete a category that still has dishes', async () => {
    const category = addCategory('rest-a', 'Soups');
    addItem('rest-a', category.id);

    const res = await as(server().delete(`${BASE}/categories/${category.id}`)).expect(409);

    expect(res.body.message).toBe(CATEGORY_HAS_ITEMS_MESSAGE);
    expect(categories).toHaveLength(1);
    expect(items).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });

  it('creates a dish in pence, available by default, in the owner restaurant, and logs it', async () => {
    const category = addCategory('rest-a', 'Rice');

    const res = await as(server().post(`${BASE}/items`))
      .send({ categoryId: category.id, name: '  Jollof rice  ', priceInPence: 850 })
      .expect(201);

    expect(res.body.item).toMatchObject({
      name: 'Jollof rice',
      priceInPence: 850,
      availability: 'AVAILABLE',
      categoryId: category.id,
      description: null,
    });
    expect(items).toHaveLength(1);
    expect(items[0].restaurantId).toBe('rest-a');
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'menu.item_created',
      targetType: 'menu_item',
      metadata: { restaurantId: 'rest-a', categoryId: category.id },
    });
  });

  it('rejects restaurantId, imageUrl, sortOrder and id on a dish, and creates nothing', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = { categoryId: category.id, name: 'Jollof rice', priceInPence: 850 };

    await as(server().post(`${BASE}/items`)).send({ ...dish, restaurantId: 'rest-b' }).expect(400);
    await as(server().post(`${BASE}/items`)).send({ ...dish, imageUrl: 'http://example.com/x.png' }).expect(400);
    await as(server().post(`${BASE}/items`)).send({ ...dish, sortOrder: 1 }).expect(400);
    await as(server().post(`${BASE}/items`)).send({ ...dish, id: randomUUID() }).expect(400);

    expect(items).toHaveLength(0);
  });

  it('rejects bad prices, and accepts the largest allowed one', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = { categoryId: category.id, name: 'Jollof rice' };

    for (const price of [0, -5, 1_000_001, 8.5, '850', null]) {
      await as(server().post(`${BASE}/items`)).send({ ...dish, priceInPence: price }).expect(400);
    }
    await as(server().post(`${BASE}/items`)).send(dish).expect(400);
    expect(items).toHaveLength(0);

    await as(server().post(`${BASE}/items`)).send({ ...dish, priceInPence: 1_000_000 }).expect(201);
    expect(items).toHaveLength(1);
  });

  it("refuses a dish in another restaurant's category or a missing one, with the same 404", async () => {
    const theirs = addCategory('rest-b', 'Their category');
    const dish = { name: 'Jollof rice', priceInPence: 850 };

    const other = await as(server().post(`${BASE}/items`)).send({ ...dish, categoryId: theirs.id }).expect(404);
    const missing = await as(server().post(`${BASE}/items`)).send({ ...dish, categoryId: randomUUID() }).expect(404);
    await as(server().post(`${BASE}/items`)).send({ ...dish, categoryId: 'not-a-uuid' }).expect(400);

    expect(other.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(items).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('stops at 200 dishes', async () => {
    const category = addCategory('rest-a', 'Rice');
    for (let i = 1; i <= 200; i++) addItem('rest-a', category.id, { name: `Dish ${i}` });

    const res = await as(server().post(`${BASE}/items`))
      .send({ categoryId: category.id, name: 'One too many', priceInPence: 100 })
      .expect(409);

    expect(res.body.message).toBe(ITEM_LIMIT_MESSAGE);
    expect(items).toHaveLength(200);
  });

  it('updates a dish and logs the field names but never the values', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = addItem('rest-a', category.id);

    const soldOut = await as(server().patch(`${BASE}/items/${dish.id}`)).send({ availability: 'SOLD_OUT' }).expect(200);
    expect(soldOut.body.item.availability).toBe('SOLD_OUT');
    expect(audits[0]).toMatchObject({
      action: 'menu.item_updated',
      metadata: { restaurantId: 'rest-a', fields: 'availability' },
    });

    await as(server().patch(`${BASE}/items/${dish.id}`)).send({ priceInPence: 925, name: 'Party jollof' }).expect(200);
    expect(items[0]).toMatchObject({ priceInPence: 925, name: 'Party jollof' });
    expect(audits[1]).toMatchObject({ metadata: { restaurantId: 'rest-a', fields: 'name,priceInPence' } });
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('925');
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('Party jollof');
  });

  it("moves a dish to another of the owner's categories, but never to another restaurant's", async () => {
    const rice = addCategory('rest-a', 'Rice');
    const soups = addCategory('rest-a', 'Soups');
    const theirs = addCategory('rest-b', 'Their category');
    const dish = addItem('rest-a', rice.id);

    await as(server().patch(`${BASE}/items/${dish.id}`)).send({ categoryId: soups.id }).expect(200);
    expect(items[0].categoryId).toBe(soups.id);

    const res = await as(server().patch(`${BASE}/items/${dish.id}`)).send({ categoryId: theirs.id }).expect(404);
    expect(res.body.message).toBe(CATEGORY_NOT_FOUND_MESSAGE);
    expect(items[0].categoryId).toBe(soups.id);
  });

  it("refuses to change or delete another restaurant's dish, with the same 404 as a missing one", async () => {
    const theirs = addCategory('rest-b', 'Their category');
    const dish = addItem('rest-b', theirs.id, { name: 'Their dish' });

    const edit = await as(server().patch(`${BASE}/items/${dish.id}`)).send({ priceInPence: 1 }).expect(404);
    const remove = await as(server().delete(`${BASE}/items/${dish.id}`)).expect(404);
    const missing = await as(server().delete(`${BASE}/items/${randomUUID()}`)).expect(404);
    await as(server().delete(`${BASE}/items/not-a-uuid`)).expect(400);

    expect(edit.body.message).toBe(ITEM_NOT_FOUND_MESSAGE);
    expect(remove.body.message).toBe(ITEM_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(ITEM_NOT_FOUND_MESSAGE);
    expect(items[0]).toMatchObject({ name: 'Their dish', priceInPence: 850 });
    expect(audits).toHaveLength(0);
  });

  it('refuses empty or invalid dish edits and changes nothing', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = addItem('rest-a', category.id);
    const url = `${BASE}/items/${dish.id}`;

    const empty = await as(server().patch(url)).send({}).expect(400);
    expect(empty.body.message).toBe(NO_CHANGES_MESSAGE);
    await as(server().patch(url)).send({ name: null }).expect(400);
    await as(server().patch(url)).send({ priceInPence: 0 }).expect(400);
    await as(server().patch(url)).send({ availability: 'GONE' }).expect(400);
    await as(server().patch(url)).send({ restaurantId: 'rest-b' }).expect(400);

    expect(items[0]).toMatchObject({ name: 'Jollof rice', priceInPence: 850, availability: 'AVAILABLE' });
    expect(audits).toHaveLength(0);
  });

  it('clears a description when it is sent blank', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = addItem('rest-a', category.id, { description: 'Smoky party rice' });

    await as(server().patch(`${BASE}/items/${dish.id}`)).send({ description: '   ' }).expect(200);

    expect(items[0].description).toBeNull();
  });

  it('deletes a dish and logs it', async () => {
    const category = addCategory('rest-a', 'Rice');
    const dish = addItem('rest-a', category.id);

    await as(server().delete(`${BASE}/items/${dish.id}`)).expect(200);

    expect(items).toHaveLength(0);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'menu.item_deleted',
      targetId: dish.id,
    });
  });

  it('rolls dish creation back if the audit record cannot be written', async () => {
    const category = addCategory('rest-a', 'Rice');
    failNextAudit = true;

    const res = await as(server().post(`${BASE}/items`))
      .send({ categoryId: category.id, name: 'Jollof rice', priceInPence: 850 })
      .expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(items).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rolls category creation back if the audit record cannot be written', async () => {
    failNextAudit = true;

    await as(server().post(`${BASE}/categories`)).send({ name: 'Soups' }).expect(500);

    expect(categories).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });
});