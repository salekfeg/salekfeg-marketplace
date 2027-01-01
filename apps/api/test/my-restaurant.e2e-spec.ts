import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  CANNOT_SUBMIT_MESSAGE,
  CHANGED_MESSAGE,
  NO_RESTAURANT_MESSAGE,
  PENDING_EDIT_MESSAGE,
  SUSPENDED_MESSAGE,
} from './../src/my-restaurant/my-restaurant.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let rows: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let beforeUpdateMany: (() => void) | null = null;
// Changes made "by someone else" at the same moment. Rolling back OUR transaction must not undo them.
let externalChanges: Array<() => void> = [];

const tokenOwner: Record<string, string> = {
  'token-a': 'user-a',
  'token-b': 'user-b',
};

function userRow(id: string): Row {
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

const pick = (row: Row, select?: Row): Row =>
  select
    ? Object.fromEntries(
        Object.entries(select)
          .filter(([, on]) => on)
          .map(([key]) => [key, row[key]]),
      )
    : { ...row };

function findOne(where: Row, select?: Row): Row | null {
  const found = rows.find((row) => matchesWhere(row, where));
  return found ? pick(found, select) : null;
}

const prismaMock = {
  user: { findUnique: async () => ({ emailVerifiedAt: new Date() }) },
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
            user: userRow(tokenOwner[token]),
          }
        : null;
    },
    update: async () => ({}),
    deleteMany: async () => ({ count: 0 }),
  },
  restaurant: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) =>
      findOne(where, select),
    findUniqueOrThrow: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = findOne(where, select);
      if (!found) throw new Error('Record not found');
      return found;
    },
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      if (
        rows.some((row) => row.ownerId === data.ownerId) ||
        rows.some((row) => row.slug === data.slug)
      ) {
        throw Object.assign(new Error('Unique constraint failed'), {
          code: 'P2002',
        });
      }
      const now = new Date();
      const row: Row = {
        id: randomUUID(),
        imageUrl: null,
        status: 'DRAFT',
        rejectionReason: null,
        submittedAt: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      rows.push(row);
      return pick(row, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (beforeUpdateMany) {
        const hook = beforeUpdateMany;
        beforeUpdateMany = null;
        hook();
        externalChanges.push(hook);
      }
      const matching = rows.filter((row) => matchesWhere(row, where));
      for (const row of matching) {
        Object.assign(row, data, { updatedAt: new Date() });
      }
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
    const rowsBefore = rows.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      rows = rowsBefore;
      audits = auditsBefore;
      // Someone else's committed changes are not undone by our rollback.
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

const complete = {
  name: 'Mama Put Kitchen',
  description: 'Home cooking.',
  cuisines: ['Nigerian'],
  phone: '+44 7700 900123',
  email: 'owner@example.com',
  addressLine: '1 High Street',
  city: 'Manchester',
  postcode: 'M1 1AA',
};

// Puts a restaurant straight into the store, owned by user A unless told otherwise.
function seed(overrides: Row = {}): Row {
  const now = new Date();
  const row: Row = {
    id: randomUUID(),
    ownerId: 'user-a',
    ...complete,
    slug: 'mama-put-kitchen',
    imageUrl: null,
    status: 'DRAFT',
    rejectionReason: null,
    submittedAt: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  rows.push(row);
  return row;
}

describe('My restaurant application (e2e, in-memory store)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    rows = [];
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
    await server().get('/me/restaurant').expect(401);
    await server().post('/me/restaurant').send(complete).expect(401);
    await server().patch('/me/restaurant').send({ city: 'Leeds' }).expect(401);
    await server().post('/me/restaurant/submit').expect(401);

    expect(rows).toHaveLength(0);
  });

  it('says there is no application yet when there is none', async () => {
    const res = await as(server().get('/me/restaurant')).expect(200);

    expect(res.body).toEqual({ restaurant: null });
  });

  it('creates a draft owned by the logged-in user, with a web address from the name and no owner id shown', async () => {
    const res = await as(server().post('/me/restaurant')).send(complete).expect(201);

    expect(res.body.restaurant).toMatchObject({
      name: 'Mama Put Kitchen',
      slug: 'mama-put-kitchen',
      status: 'DRAFT',
      cuisines: ['Nigerian'],
      city: 'Manchester',
    });
    expect(JSON.stringify(res.body)).not.toContain('ownerId');
    expect(rows).toHaveLength(1);
    expect(rows[0].ownerId).toBe('user-a');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.created',
      targetType: 'restaurant',
      targetId: rows[0].id,
    });
  });

  it('rejects status, ownerId, slug, imageUrl and rejectionReason, and creates nothing', async () => {
    await as(server().post('/me/restaurant'))
      .send({
        ...complete,
        status: 'APPROVED',
        ownerId: 'user-b',
        slug: 'mine',
        imageUrl: 'http://example.com/x.png',
        rejectionReason: 'x',
      })
      .expect(400);

    expect(rows).toHaveLength(0);
  });

  it('needs a name to start an application', async () => {
    await as(server().post('/me/restaurant'))
      .send({ city: 'Manchester' })
      .expect(400);

    expect(rows).toHaveLength(0);
  });

  it('allows only one restaurant per user', async () => {
    seed();

    const res = await as(server().post('/me/restaurant'))
      .send({ ...complete, name: 'Another Name' })
      .expect(409);

    expect(res.body.message).toBe('You already have a restaurant application.');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Mama Put Kitchen');
  });

  it('gives a different web address when the name is already taken by someone else', async () => {
    seed({ ownerId: 'someone-else', slug: 'mama-put-kitchen' });

    const res = await as(server().post('/me/restaurant')).send(complete).expect(201);

    expect(res.body.restaurant.slug).toMatch(/^mama-put-kitchen-[0-9a-f]{6}$/);
    expect(rows).toHaveLength(2);
    expect(rows[1].ownerId).toBe('user-a');
  });

  it('rolls the creation back if the audit record cannot be written', async () => {
    failNextAudit = true;

    const res = await as(server().post('/me/restaurant')).send(complete).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(rows).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('shows the owner their own restaurant, including the rejection reason', async () => {
    seed({ status: 'REJECTED', rejectionReason: 'Please add a menu photo' });

    const res = await as(server().get('/me/restaurant')).expect(200);

    expect(res.body.restaurant.status).toBe('REJECTED');
    expect(res.body.restaurant.rejectionReason).toBe('Please add a menu photo');
  });

  it('edits a draft, keeps the web address, and logs field names but never values', async () => {
    seed();

    const res = await as(server().patch('/me/restaurant'))
      .send({ name: 'Mama Put Kitchen Deluxe', city: 'Salford' })
      .expect(200);

    expect(res.body.restaurant).toMatchObject({
      name: 'Mama Put Kitchen Deluxe',
      slug: 'mama-put-kitchen',
      city: 'Salford',
    });
    expect(audits[0]).toMatchObject({
      action: 'restaurant.updated',
      metadata: { fields: 'name,city' },
    });
    expect(JSON.stringify(audits[0])).not.toContain('Salford');
  });

  it('clears an optional field when it is sent blank, but never lets the name be cleared', async () => {
    seed();

    const cleared = await as(server().patch('/me/restaurant'))
      .send({ city: '   ', description: '' })
      .expect(200);

    expect(cleared.body.restaurant.city).toBeNull();
    expect(cleared.body.restaurant.description).toBeNull();

    await as(server().patch('/me/restaurant')).send({ name: null }).expect(400);
    expect(rows[0].name).toBe('Mama Put Kitchen');
  });

  it('refuses to edit status, slug or owner, and changes nothing', async () => {
    seed();

    await as(server().patch('/me/restaurant')).send({ status: 'APPROVED' }).expect(400);
    await as(server().patch('/me/restaurant')).send({ slug: 'x' }).expect(400);
    await as(server().patch('/me/restaurant')).send({ ownerId: 'user-b' }).expect(400);

    expect(rows[0].status).toBe('DRAFT');
    expect(rows[0].ownerId).toBe('user-a');
    expect(rows[0].slug).toBe('mama-put-kitchen');
  });

  it('refuses to edit while the application is being reviewed', async () => {
    seed({ status: 'PENDING_APPROVAL' });

    const res = await as(server().patch('/me/restaurant')).send({ city: 'Leeds' }).expect(409);

    expect(res.body.message).toBe(PENDING_EDIT_MESSAGE);
    expect(rows[0].city).toBe('Manchester');
  });

  it('refuses to edit a suspended restaurant', async () => {
    seed({ status: 'SUSPENDED' });

    const res = await as(server().patch('/me/restaurant')).send({ city: 'Leeds' }).expect(409);

    expect(res.body.message).toBe(SUSPENDED_MESSAGE);
    expect(rows[0].city).toBe('Manchester');
  });

  it('lets an approved restaurant be edited and keeps it approved, and lets a rejected one be edited', async () => {
    seed({ status: 'APPROVED' });

    await as(server().patch('/me/restaurant')).send({ description: 'New text' }).expect(200);
    expect(rows[0].description).toBe('New text');
    expect(rows[0].status).toBe('APPROVED');

    rows[0].status = 'REJECTED';
    await as(server().patch('/me/restaurant')).send({ description: 'Newer text' }).expect(200);
    expect(rows[0].description).toBe('Newer text');
    expect(rows[0].status).toBe('REJECTED');
  });

  it('refuses an edit that changes nothing', async () => {
    seed();

    await as(server().patch('/me/restaurant')).send({}).expect(400);

    expect(audits).toHaveLength(0);
  });

  it('says there is nothing to edit when there is no application', async () => {
    const res = await as(server().patch('/me/restaurant')).send({ city: 'Leeds' }).expect(404);

    expect(res.body.message).toBe(NO_RESTAURANT_MESSAGE);
  });

  it('refuses the write if the status changed while saving an edit', async () => {
    seed();
    beforeUpdateMany = () => {
      rows[0].status = 'PENDING_APPROVAL';
    };

    const res = await as(server().patch('/me/restaurant')).send({ city: 'Leeds' }).expect(409);

    expect(res.body.message).toBe(CHANGED_MESSAGE);
    expect(rows[0].city).toBe('Manchester');
    expect(audits).toHaveLength(0);
  });

  it('lists every missing field when submitting an incomplete application', async () => {
    seed({ description: null, phone: null, cuisines: [] });

    const res = await as(server().post('/me/restaurant/submit')).expect(400);

    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'Add a description before submitting.',
        'Choose at least one cuisine before submitting.',
        'Add a phone number before submitting.',
      ]),
    );
    expect(rows[0].status).toBe('DRAFT');
    expect(audits).toHaveLength(0);
  });

  it('submits a complete draft for review and logs it', async () => {
    seed();

    const res = await as(server().post('/me/restaurant/submit')).expect(200);

    expect(res.body.restaurant.status).toBe('PENDING_APPROVAL');
    expect(res.body.restaurant.submittedAt).not.toBeNull();
    expect(rows[0].status).toBe('PENDING_APPROVAL');
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.submitted',
      targetType: 'restaurant',
      metadata: { from: 'DRAFT' },
    });
  });

  it('lets a rejected application be submitted again, and clears the old rejection', async () => {
    seed({
      status: 'REJECTED',
      rejectionReason: 'Add a photo',
      reviewedAt: new Date(),
    });

    const res = await as(server().post('/me/restaurant/submit')).expect(200);

    expect(res.body.restaurant.status).toBe('PENDING_APPROVAL');
    expect(res.body.restaurant.rejectionReason).toBeNull();
    expect(res.body.restaurant.reviewedAt).toBeNull();
    expect(audits[0]).toMatchObject({ metadata: { from: 'REJECTED' } });
  });

  it('refuses to submit from pending, approved or suspended', async () => {
    for (const status of ['PENDING_APPROVAL', 'APPROVED', 'SUSPENDED']) {
      rows = [];
      seed({ status });

      const res = await as(server().post('/me/restaurant/submit')).expect(409);

      expect(res.body.message).toBe(CANNOT_SUBMIT_MESSAGE);
      expect(rows[0].status).toBe(status);
    }
  });

  it('does not overwrite a decision made while the submission was being saved', async () => {
    seed();
    beforeUpdateMany = () => {
      rows[0].status = 'APPROVED';
    };

    const res = await as(server().post('/me/restaurant/submit')).expect(409);

    expect(res.body.message).toBe(CHANGED_MESSAGE);
    expect(rows[0].status).toBe('APPROVED');
    expect(audits).toHaveLength(0);
  });

  it('rolls the submission back if the audit record cannot be written', async () => {
    seed();
    failNextAudit = true;

    await as(server().post('/me/restaurant/submit')).expect(500);

    expect(rows[0].status).toBe('DRAFT');
    expect(rows[0].submittedAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('says there is nothing to submit when there is no application', async () => {
    const res = await as(server().post('/me/restaurant/submit')).expect(404);

    expect(res.body.message).toBe(NO_RESTAURANT_MESSAGE);
  });

  it("keeps one user away from another user's application", async () => {
    seed();

    const seen = await as(server().get('/me/restaurant'), 'token-b').expect(200);
    expect(seen.body).toEqual({ restaurant: null });
    expect(JSON.stringify(seen.body)).not.toContain('Mama');

    await as(server().patch('/me/restaurant'), 'token-b').send({ city: 'Leeds' }).expect(404);
    await as(server().post('/me/restaurant/submit'), 'token-b').expect(404);

    expect(rows[0].status).toBe('DRAFT');
    expect(rows[0].city).toBe('Manchester');
  });
});