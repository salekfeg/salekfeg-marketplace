import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  CHEF_ALREADY_EXISTS_MESSAGE,
  CHEF_CANNOT_SUBMIT_MESSAGE,
  CHEF_CHANGED_MESSAGE,
  CHEF_PENDING_EDIT_MESSAGE,
  CHEF_SUSPENDED_MESSAGE,
  NO_CHEF_MESSAGE,
} from './../src/my-chef/my-chef.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let chefs: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
// How many visible packages the chef has. The default lets submissions pass, and one test sets it to 0.
let activePackages = 1;
let lastPackageCountWhere: Row | null = null;
let beforeUpdateMany: (() => void) | null = null;
// Changes made "by someone else" at the same moment. Rolling back OUR transaction must not undo them.
let externalChanges: Array<() => void> = [];

const tokenOwner: Record<string, string> = {
  'token-a': 'user-a',
  'token-b': 'user-b',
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

const pick = (row: Row, select?: Row): Row =>
  select
    ? Object.fromEntries(
        Object.entries(select)
          .filter(([, on]) => on)
          .map(([key]) => [key, row[key]]),
      )
    : { ...row };

function findOne(where: Row, select?: Row): Row | null {
  const found = chefs.find((row) => matchesWhere(row, where));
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
            user: sessionUser(tokenOwner[token]),
          }
        : null;
    },
    update: async () => ({}),
    deleteMany: async () => ({ count: 0 }),
  },
  chefProfile: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) =>
      findOne(where, select),
    findUniqueOrThrow: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = findOne(where, select);
      if (!found) throw new Error('Record not found');
      return found;
    },
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      if (
        chefs.some((row) => row.userId === data.userId) ||
        chefs.some((row) => row.slug === data.slug)
      ) {
        throw Object.assign(new Error('Unique constraint failed'), {
          code: 'P2002',
        });
      }
      const now = new Date();
      const row: Row = {
        id: randomUUID(),
        photoUrl: null,
        status: 'DRAFT',
        rejectionReason: null,
        submittedAt: null,
        reviewedAt: null,
        foodSafetyDeclaredAt: null,
        minimumNoticeDays: 2,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      chefs.push(row);
      return pick(row, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (beforeUpdateMany) {
        const hook = beforeUpdateMany;
        beforeUpdateMany = null;
        hook();
        externalChanges.push(hook);
      }
      const matching = chefs.filter((row) => matchesWhere(row, where));
      for (const row of matching) {
        Object.assign(row, data, { updatedAt: new Date() });
      }
      return { count: matching.length };
    },
  },
    chefPackage: {
    count: async ({ where }: { where: Row }) => {
      lastPackageCountWhere = where;
      return activePackages;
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
    const chefsBefore = chefs.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      chefs = chefsBefore;
      audits = auditsBefore;
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

const complete = {
  displayName: 'Chef Ada',
  bio: 'I cook Nigerian food.',
  yearsOfExperience: 8,
  specialities: ['Suya', 'Jollof'],
  cuisines: ['Nigerian'],
  serviceAreas: ['Manchester', 'Salford'],
  availableWeekdays: [5, 6, 7],
  minimumNoticeDays: 3,
};

const DECLARE = { foodSafetyDeclaration: true };

// Puts a profile straight into the store, owned by user A unless told otherwise.
function seed(overrides: Row = {}): Row {
  const now = new Date();
  const row: Row = {
    id: randomUUID(),
    userId: 'user-a',
    ...complete,
    slug: 'chef-ada',
    photoUrl: null,
    status: 'DRAFT',
    rejectionReason: null,
    submittedAt: null,
    reviewedAt: null,
    foodSafetyDeclaredAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  chefs.push(row);
  return row;
}

describe('My chef application (e2e, in-memory store)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    chefs = [];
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
    await server().get('/me/chef').expect(401);
    await server().post('/me/chef').send(complete).expect(401);
    await server().patch('/me/chef').send({ bio: 'x' }).expect(401);
    await server().post('/me/chef/submit').send(DECLARE).expect(401);

    expect(chefs).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('says there is no application yet when there is none', async () => {
    const res = await as(server().get('/me/chef')).expect(200);

    expect(res.body).toEqual({ chef: null });
  });

  it('creates a draft owned by the logged-in user, with a web address from the name and no user id shown', async () => {
    const res = await as(server().post('/me/chef')).send(complete).expect(201);

    expect(res.body.chef).toMatchObject({
      displayName: 'Chef Ada',
      slug: 'chef-ada',
      status: 'DRAFT',
      cuisines: ['Nigerian'],
      serviceAreas: ['Manchester', 'Salford'],
      availableWeekdays: [5, 6, 7],
      minimumNoticeDays: 3,
      foodSafetyDeclaredAt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('userId');
    expect(chefs).toHaveLength(1);
    expect(chefs[0].userId).toBe('user-a');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.created',
      targetType: 'chef_profile',
      targetId: chefs[0].id,
    });
  });

  it('cleans up areas, specialities and weekdays when creating', async () => {
    const res = await as(server().post('/me/chef'))
      .send({
        displayName: 'Chef Ada',
        serviceAreas: ['manchester', 'LONDON', 'manchester'],
        specialities: [' suya ', 'Suya', 'jollof'],
        availableWeekdays: [7, 1],
      })
      .expect(201);

    expect(res.body.chef.serviceAreas).toEqual(['Manchester', 'London']);
    expect(res.body.chef.specialities).toEqual(['suya', 'jollof']);
    expect(res.body.chef.availableWeekdays).toEqual([1, 7]);
  });

  it('rejects status, userId, slug, photoUrl, rejectionReason and the declaration time, and creates nothing', async () => {
    await as(server().post('/me/chef'))
      .send({
        ...complete,
        status: 'APPROVED',
        userId: 'user-b',
        slug: 'mine',
        photoUrl: 'http://example.com/x.png',
        rejectionReason: 'x',
        foodSafetyDeclaredAt: '2026-01-01T00:00:00.000Z',
      })
      .expect(400);

    expect(chefs).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('needs a display name to start an application', async () => {
    await as(server().post('/me/chef')).send({ bio: 'Hello there' }).expect(400);

    expect(chefs).toHaveLength(0);
  });

  it('allows only one profile per user', async () => {
    seed();

    const res = await as(server().post('/me/chef'))
      .send({ ...complete, displayName: 'Another Name' })
      .expect(409);

    expect(res.body.message).toBe(CHEF_ALREADY_EXISTS_MESSAGE);
    expect(chefs).toHaveLength(1);
    expect(chefs[0].displayName).toBe('Chef Ada');
  });

  it('gives a different web address when the name is already taken by someone else', async () => {
    seed({ userId: 'someone-else', slug: 'chef-ada' });

    const res = await as(server().post('/me/chef')).send(complete).expect(201);

    expect(res.body.chef.slug).toMatch(/^chef-ada-[0-9a-f]{6}$/);
    expect(chefs).toHaveLength(2);
    expect(chefs[1].userId).toBe('user-a');
  });

  it('rolls the creation back if the audit record cannot be written', async () => {
    failNextAudit = true;

    const res = await as(server().post('/me/chef')).send(complete).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(chefs).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('shows the owner their own profile, including the rejection reason', async () => {
    seed({ status: 'REJECTED', rejectionReason: 'Please add more detail' });

    const res = await as(server().get('/me/chef')).expect(200);

    expect(res.body.chef.status).toBe('REJECTED');
    expect(res.body.chef.rejectionReason).toBe('Please add more detail');
  });

  it('edits a draft, keeps the web address, and logs field names but never values', async () => {
    seed();

    const res = await as(server().patch('/me/chef'))
      .send({ displayName: 'Chef Ada Deluxe', serviceAreas: ['salford'] })
      .expect(200);

    expect(res.body.chef).toMatchObject({
      displayName: 'Chef Ada Deluxe',
      slug: 'chef-ada',
      serviceAreas: ['Salford'],
    });
    expect(audits[0]).toMatchObject({
      action: 'chef.updated',
      metadata: { fields: 'displayName,serviceAreas' },
    });
    expect(JSON.stringify(audits[0])).not.toContain('Salford');
  });

  it('clears optional fields when they are sent blank, but never lets the name be cleared', async () => {
    seed();

    const cleared = await as(server().patch('/me/chef'))
      .send({ bio: '   ', yearsOfExperience: null })
      .expect(200);

    expect(cleared.body.chef.bio).toBeNull();
    expect(cleared.body.chef.yearsOfExperience).toBeNull();

    await as(server().patch('/me/chef')).send({ displayName: null }).expect(400);
    expect(chefs[0].displayName).toBe('Chef Ada');
  });

  it('refuses to edit status, slug, userId, photo or the declaration time, and changes nothing', async () => {
    seed();

    await as(server().patch('/me/chef')).send({ status: 'APPROVED' }).expect(400);
    await as(server().patch('/me/chef')).send({ slug: 'x' }).expect(400);
    await as(server().patch('/me/chef')).send({ userId: 'user-b' }).expect(400);
    await as(server().patch('/me/chef')).send({ photoUrl: 'http://x.example/y.png' }).expect(400);
    await as(server().patch('/me/chef'))
      .send({ foodSafetyDeclaredAt: '2026-01-01T00:00:00.000Z' })
      .expect(400);

    expect(chefs[0].status).toBe('DRAFT');
    expect(chefs[0].userId).toBe('user-a');
    expect(chefs[0].slug).toBe('chef-ada');
    expect(chefs[0].photoUrl).toBeNull();
    expect(chefs[0].foodSafetyDeclaredAt).toBeNull();
  });

  it('refuses to edit while the application is being reviewed', async () => {
    seed({ status: 'PENDING_APPROVAL' });

    const res = await as(server().patch('/me/chef')).send({ bio: 'New bio' }).expect(409);

    expect(res.body.message).toBe(CHEF_PENDING_EDIT_MESSAGE);
    expect(chefs[0].bio).toBe('I cook Nigerian food.');
  });

  it('refuses to edit a suspended profile', async () => {
    seed({ status: 'SUSPENDED' });

    const res = await as(server().patch('/me/chef')).send({ bio: 'New bio' }).expect(409);

    expect(res.body.message).toBe(CHEF_SUSPENDED_MESSAGE);
    expect(chefs[0].bio).toBe('I cook Nigerian food.');
  });

  it('lets an approved profile be edited and keeps it approved, and lets a rejected one be edited', async () => {
    seed({ status: 'APPROVED' });

    await as(server().patch('/me/chef')).send({ bio: 'New text' }).expect(200);
    expect(chefs[0].bio).toBe('New text');
    expect(chefs[0].status).toBe('APPROVED');

    chefs[0].status = 'REJECTED';
    await as(server().patch('/me/chef')).send({ bio: 'Newer text' }).expect(200);
    expect(chefs[0].bio).toBe('Newer text');
    expect(chefs[0].status).toBe('REJECTED');
  });

  it('refuses an edit that changes nothing', async () => {
    seed();

    await as(server().patch('/me/chef')).send({}).expect(400);

    expect(audits).toHaveLength(0);
  });

  it('says there is nothing to edit when there is no application', async () => {
    const res = await as(server().patch('/me/chef')).send({ bio: 'New bio' }).expect(404);

    expect(res.body.message).toBe(NO_CHEF_MESSAGE);
  });

  it('refuses the write if the status changed while saving an edit', async () => {
    seed();
    beforeUpdateMany = () => {
      chefs[0].status = 'PENDING_APPROVAL';
    };

    const res = await as(server().patch('/me/chef')).send({ bio: 'New bio' }).expect(409);

    expect(res.body.message).toBe(CHEF_CHANGED_MESSAGE);
    expect(chefs[0].bio).toBe('I cook Nigerian food.');
    expect(audits).toHaveLength(0);
  });

  it('insists on the food safety declaration, and changes nothing without it', async () => {
    seed();

    const missing = await as(server().post('/me/chef/submit')).send({}).expect(400);
    expect(missing.body.message).toContain(
      'Please confirm the food safety declaration before submitting.',
    );
    await as(server().post('/me/chef/submit')).send({ foodSafetyDeclaration: false }).expect(400);
    await as(server().post('/me/chef/submit')).send({ foodSafetyDeclaration: 'true' }).expect(400);

    expect(chefs[0].status).toBe('DRAFT');
    expect(chefs[0].foodSafetyDeclaredAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('lists every missing item when submitting an incomplete application', async () => {
    seed({ bio: null, cuisines: [], serviceAreas: [], availableWeekdays: [] });

    const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(400);

    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'Add a short bio before submitting.',
        'Choose at least one cuisine before submitting.',
        'Add at least one area you cover before submitting.',
        'Choose at least one day you take bookings before submitting.',
      ]),
    );
    expect(chefs[0].status).toBe('DRAFT');
    expect(audits).toHaveLength(0);
  });

  it('submits a complete draft for review, records the declaration and logs it', async () => {
    seed();

    const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(200);

    expect(res.body.chef.status).toBe('PENDING_APPROVAL');
    expect(res.body.chef.submittedAt).not.toBeNull();
    expect(res.body.chef.foodSafetyDeclaredAt).not.toBeNull();
    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.submitted',
      targetType: 'chef_profile',
      metadata: { from: 'DRAFT' },
    });
  });

  it('lets a rejected application be submitted again, clears the old rejection and records a fresh declaration', async () => {
    const oldDeclaration = new Date('2026-01-01T00:00:00.000Z');
    seed({
      status: 'REJECTED',
      rejectionReason: 'Add more detail',
      reviewedAt: new Date(),
      foodSafetyDeclaredAt: oldDeclaration,
    });

    const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(200);

    expect(res.body.chef.status).toBe('PENDING_APPROVAL');
    expect(res.body.chef.rejectionReason).toBeNull();
    expect(res.body.chef.reviewedAt).toBeNull();
    expect(new Date(res.body.chef.foodSafetyDeclaredAt).getTime()).toBeGreaterThan(
      oldDeclaration.getTime(),
    );
    expect(audits[0]).toMatchObject({ metadata: { from: 'REJECTED' } });
  });

  it('refuses to submit from pending, approved or suspended', async () => {
    for (const status of ['PENDING_APPROVAL', 'APPROVED', 'SUSPENDED']) {
      chefs = [];
      audits = [];
      seed({ status });

      const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(409);

      expect(res.body.message).toBe(CHEF_CANNOT_SUBMIT_MESSAGE);
      expect(chefs[0].status).toBe(status);
      expect(audits).toHaveLength(0);
    }
  });

  it('does not overwrite a decision made while the submission was being saved', async () => {
    seed();
    beforeUpdateMany = () => {
      chefs[0].status = 'APPROVED';
    };

    const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(409);

    expect(res.body.message).toBe(CHEF_CHANGED_MESSAGE);
    expect(chefs[0].status).toBe('APPROVED');
    expect(audits).toHaveLength(0);
  });

  it('rolls the submission back if the audit record cannot be written', async () => {
    seed();
    failNextAudit = true;

    await as(server().post('/me/chef/submit')).send(DECLARE).expect(500);

    expect(chefs[0].status).toBe('DRAFT');
    expect(chefs[0].submittedAt).toBeNull();
    expect(chefs[0].foodSafetyDeclaredAt).toBeNull();
    expect(audits).toHaveLength(0);
  });

    it("needs at least one visible package, and counts only this chef's visible ones", async () => {
    seed();
    activePackages = 0;

    try {
      const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(400);

      expect(res.body.message).toEqual(
        expect.arrayContaining([
          'Add at least one package that customers can see before submitting.',
        ]),
      );
      expect(chefs[0].status).toBe('DRAFT');
      expect(audits).toHaveLength(0);
    } finally {
      activePackages = 1;
    }

    await as(server().post('/me/chef/submit')).send(DECLARE).expect(200);

    // Only this chef's packages, and only the ones customers can see.
    expect(lastPackageCountWhere).toEqual({
      chefProfileId: chefs[0].id,
      isActive: true,
    });
  });

  it('says there is nothing to submit when there is no application', async () => {
    const res = await as(server().post('/me/chef/submit')).send(DECLARE).expect(404);

    expect(res.body.message).toBe(NO_CHEF_MESSAGE);
  });

  it("keeps one user away from another user's application", async () => {
    seed();

    const seen = await as(server().get('/me/chef'), 'token-b').expect(200);
    expect(seen.body).toEqual({ chef: null });
    expect(JSON.stringify(seen.body)).not.toContain('Chef Ada');

    await as(server().patch('/me/chef'), 'token-b').send({ bio: 'Hijacked' }).expect(404);
    await as(server().post('/me/chef/submit'), 'token-b').send(DECLARE).expect(404);

    expect(chefs[0].status).toBe('DRAFT');
    expect(chefs[0].bio).toBe('I cook Nigerian food.');
  });
});