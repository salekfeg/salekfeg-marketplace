import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import {
  CHEF_ACTION_NOT_AVAILABLE_MESSAGE,
  CHEF_NOT_FOUND_MESSAGE,
  CHEF_REVIEW_CHANGED_MESSAGE,
  OWN_CHEF_PROFILE_MESSAGE,
} from './../src/admin-chefs/admin-chefs.service.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { FORBIDDEN_MESSAGE } from './../src/auth/roles.guard.js';
import { AUTH_REQUIRED_MESSAGE } from './../src/auth/session-auth.guard.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let chefs: Row[] = [];
let userRoles: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let failNextRoleGrant = false;
let beforeUpdateMany: (() => void) | null = null;
// Changes made "by someone else" at the same moment. Rolling back OUR transaction must not undo them.
let externalChanges: Array<() => void> = [];

const people: Record<string, Row> = {
  'admin-1': {
    id: 'admin-1',
    email: 'admin@example.com',
    firstName: 'Ada',
    lastName: 'Admin',
    phone: null,
    passwordHash: '$argon2id$never-in-a-response',
    roles: ['ADMIN'],
  },
  'customer-1': {
    id: 'customer-1',
    email: 'customer@example.com',
    firstName: 'Cora',
    lastName: 'Customer',
    phone: null,
    passwordHash: '$argon2id$never-in-a-response',
    roles: ['CUSTOMER'],
  },
  'chef-user-1': {
    id: 'chef-user-1',
    email: 'chef@example.com',
    firstName: 'Chidi',
    lastName: 'Chef',
    phone: '+44 7700 900123',
    passwordHash: '$argon2id$never-in-a-response',
    roles: ['CUSTOMER'],
  },
};

const tokenOwner: Record<string, string> = {
  'admin-token': 'admin-1',
  'customer-token': 'customer-1',
};

function sessionUser(id: string): Row {
  const person = people[id];
  return {
    id: person.id,
    email: person.email,
    firstName: person.firstName,
    lastName: person.lastName,
    passwordHash: person.passwordHash,
    status: 'ACTIVE',
    roles: person.roles.map((role: string) => ({ role })),
  };
}

const matchesWhere = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) => row[key] === value);

// Keeps only the columns named in "select", like the database does.
function pick(row: Row, select?: Row): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const [key, value] of Object.entries(select)) {
    if (value === true) {
      out[key] = row[key];
    } else if (key === 'user' && value) {
      const person = people[row.userId];
      out.user = person ? pick(person, value.select) : null;
    }
  }
  return out;
}

function findOne(where: Row, select?: Row): Row | null {
  const found = chefs.find((row) => matchesWhere(row, where));
  return found ? pick(found, select) : null;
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
  chefProfile: {
    findMany: async ({
      where,
      select,
      skip = 0,
      take,
    }: {
      where: Row;
      select?: Row;
      skip?: number;
      take?: number;
    }) => {
      const matching = chefs
        .filter((row) => matchesWhere(row, where))
        .sort(
          (a, b) =>
            (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0) ||
            a.id.localeCompare(b.id),
        );
      return matching
        .slice(skip, take === undefined ? undefined : skip + take)
        .map((row) => pick(row, select));
    },
    count: async ({ where }: { where: Row }) =>
      chefs.filter((row) => matchesWhere(row, where)).length,
    findUnique: async ({ where, select }: { where: Row; select?: Row }) =>
      findOne(where, select),
    findUniqueOrThrow: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = findOne(where, select);
      if (!found) throw new Error('Record not found');
      return found;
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
  userRole: {
    upsert: async ({
      where,
      create,
    }: {
      where: { userId_role: { userId: string; role: string } };
      create: Row;
    }) => {
      if (failNextRoleGrant) {
        failNextRoleGrant = false;
        throw new Error('role grant unavailable');
      }
      const { userId, role } = where.userId_role;
      const exists = userRoles.some((row) => row.userId === userId && row.role === role);
      if (!exists) userRoles.push({ ...create });
      return create;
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
    const rolesBefore = userRoles.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      chefs = chefsBefore;
      userRoles = rolesBefore;
      audits = auditsBefore;
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

function seed(overrides: Row = {}): Row {
  const now = new Date();
  const row: Row = {
    id: randomUUID(),
    userId: 'chef-user-1',
    displayName: 'Chef Ada',
    slug: 'chef-ada',
    bio: 'I cook Nigerian food.',
    yearsOfExperience: 8,
    specialities: ['Suya'],
    cuisines: ['Nigerian'],
    serviceAreas: ['Manchester'],
    availableWeekdays: [5, 6],
    minimumNoticeDays: 2,
    foodSafetyDeclaredAt: new Date('2026-11-01T09:00:00.000Z'),
    photoUrl: null,
    status: 'PENDING_APPROVAL',
    rejectionReason: null,
    submittedAt: new Date('2026-11-01T10:00:00.000Z'),
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  chefs.push(row);
  return row;
}

const GOOD_REASON = 'This is a good enough reason.';

describe('Admin home chef review (e2e, in-memory store)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    chefs = [];
    userRoles = [];
    audits = [];
    failNextAudit = false;
    failNextRoleGrant = false;
    beforeUpdateMany = null;
    externalChanges = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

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
  const as = (call: request.Test, token = 'admin-token') =>
    call.set('Cookie', `salekfeg_session=${token}`);
  const approve = (id: string) => as(server().post(`/admin/chefs/${id}/approve`));
  const reject = (id: string, reason = GOOD_REASON) =>
    as(server().post(`/admin/chefs/${id}/reject`)).send({ reason });
  const suspend = (id: string, reason = GOOD_REASON) =>
    as(server().post(`/admin/chefs/${id}/suspend`)).send({ reason });
  const reinstate = (id: string) => as(server().post(`/admin/chefs/${id}/reinstate`));

  function everyEndpoint(id: string) {
    return [
      () => server().get('/admin/chefs'),
      () => server().get(`/admin/chefs/${id}`),
      () => server().post(`/admin/chefs/${id}/approve`),
      () => server().post(`/admin/chefs/${id}/reject`).send({ reason: GOOD_REASON }),
      () => server().post(`/admin/chefs/${id}/suspend`).send({ reason: GOOD_REASON }),
      () => server().post(`/admin/chefs/${id}/reinstate`),
    ];
  }

  it('refuses every endpoint when nobody is logged in', async () => {
    const { id } = seed();

    for (const call of everyEndpoint(id)) {
      const res = await call().expect(401);
      expect(res.body.message).toBe(AUTH_REQUIRED_MESSAGE);
    }

    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('refuses a customer on every endpoint with 403 and changes nothing', async () => {
    const { id } = seed();

    for (const call of everyEndpoint(id)) {
      const res = await as(call(), 'customer-token').expect(403);
      expect(res.body.message).toBe(FORBIDDEN_MESSAGE);
    }

    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('lists pending applications by default, oldest first, with contact details and the declaration time, and no password hash', async () => {
    seed({ displayName: 'Second', slug: 's2', submittedAt: new Date('2026-11-03T10:00:00.000Z') });
    seed({ displayName: 'First', slug: 's1', submittedAt: new Date('2026-11-01T10:00:00.000Z') });
    seed({ displayName: 'Draft one', slug: 's3', status: 'DRAFT', submittedAt: null });
    seed({ displayName: 'Approved one', slug: 's4', status: 'APPROVED' });

    const res = await as(server().get('/admin/chefs')).expect(200);

    expect(res.body.items.map((item: { displayName: string }) => item.displayName)).toEqual([
      'First',
      'Second',
    ]);
    expect(res.body.total).toBe(2);
    expect(res.body.items[0].user).toMatchObject({
      email: 'chef@example.com',
      firstName: 'Chidi',
    });
    expect(res.body.items[0].foodSafetyDeclaredAt).not.toBeNull();
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('argon2id');
  });

  it('filters by status, and rejects an unknown status, an unknown field or a huge page size', async () => {
    seed({ slug: 's1' });
    seed({ slug: 's2', status: 'APPROVED' });

    const approved = await as(server().get('/admin/chefs?status=APPROVED')).expect(200);
    expect(approved.body.items).toHaveLength(1);
    expect(approved.body.items[0].status).toBe('APPROVED');

    await as(server().get('/admin/chefs?status=NONSENSE')).expect(400);
    await as(server().get('/admin/chefs?userId=chef-user-1')).expect(400);
    await as(server().get('/admin/chefs?pageSize=500')).expect(400);
  });

  it('pages the results and reports the total', async () => {
    seed({ slug: 's1', submittedAt: new Date('2026-11-01T10:00:00.000Z') });
    seed({ slug: 's2', submittedAt: new Date('2026-11-02T10:00:00.000Z') });
    seed({ slug: 's3', submittedAt: new Date('2026-11-03T10:00:00.000Z') });

    const res = await as(server().get('/admin/chefs?page=2&pageSize=2')).expect(200);

    expect(res.body.items).toHaveLength(1);
    expect(res.body.total).toBe(3);
    expect(res.body.page).toBe(2);
  });

  it('shows one application in full, with the chef', async () => {
    const { id } = seed();

    const res = await as(server().get(`/admin/chefs/${id}`)).expect(200);

    expect(res.body.chef).toMatchObject({
      id,
      displayName: 'Chef Ada',
      status: 'PENDING_APPROVAL',
      availableWeekdays: [5, 6],
      user: { email: 'chef@example.com', phone: '+44 7700 900123' },
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('answers 404 for an unknown id and 400 for an id that is not a UUID', async () => {
    const res = await as(server().get(`/admin/chefs/${randomUUID()}`)).expect(404);
    expect(res.body.message).toBe(CHEF_NOT_FOUND_MESSAGE);

    await as(server().get('/admin/chefs/not-a-uuid')).expect(400);
    await approve('not-a-uuid').expect(400);
  });

  it('approves: sets approved, clears the old reason, grants the chef role and records the reviewer', async () => {
    const { id } = seed({ rejectionReason: 'An old reason' });

    const res = await approve(id).expect(200);

    expect(res.body.chef.status).toBe('APPROVED');
    expect(res.body.chef.rejectionReason).toBeNull();
    expect(res.body.chef.reviewedAt).not.toBeNull();
    expect(userRoles).toEqual([{ userId: 'chef-user-1', role: 'HOME_CHEF' }]);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'admin-1',
      action: 'chef.approved',
      targetType: 'chef_profile',
      targetId: id,
      metadata: { from: 'PENDING_APPROVAL', userId: 'chef-user-1', roleGranted: true },
    });
  });

  it('does not give the chef the role twice', async () => {
    const { id } = seed();
    userRoles.push({ userId: 'chef-user-1', role: 'HOME_CHEF' });

    await approve(id).expect(200);

    expect(userRoles.filter((row) => row.role === 'HOME_CHEF')).toHaveLength(1);
  });

  it('refuses to approve anything that is not pending', async () => {
    for (const status of ['DRAFT', 'APPROVED', 'REJECTED', 'SUSPENDED']) {
      chefs = [];
      userRoles = [];
      audits = [];
      const { id } = seed({ status });

      const res = await approve(id).expect(409);

      expect(res.body.message).toBe(CHEF_ACTION_NOT_AVAILABLE_MESSAGE);
      expect(chefs[0].status).toBe(status);
      expect(userRoles).toHaveLength(0);
      expect(audits).toHaveLength(0);
    }
  });

  it('rejects with a reason: stores it for the chef, grants no role and logs it', async () => {
    const { id } = seed();

    const res = await reject(id, 'Please add more about your experience.').expect(200);

    expect(res.body.chef.status).toBe('REJECTED');
    expect(res.body.chef.rejectionReason).toBe('Please add more about your experience.');
    expect(userRoles).toHaveLength(0);
    expect(audits[0]).toMatchObject({
      actorId: 'admin-1',
      action: 'chef.rejected',
      metadata: {
        from: 'PENDING_APPROVAL',
        reason: 'Please add more about your experience.',
      },
    });
  });

  it('insists on a real reason to reject or suspend, and changes nothing without one', async () => {
    const { id } = seed();

    for (const action of ['reject', 'suspend']) {
      const url = `/admin/chefs/${id}/${action}`;
      await as(server().post(url)).send({}).expect(400);
      await as(server().post(url)).send({ reason: 'no' }).expect(400);
      await as(server().post(url)).send({ reason: 'x'.repeat(501) }).expect(400);
      await as(server().post(url)).send({ reason: GOOD_REASON, status: 'APPROVED' }).expect(400);
    }

    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(audits).toHaveLength(0);
  });

  it('refuses to reject anything that is not pending', async () => {
    for (const status of ['DRAFT', 'APPROVED', 'REJECTED', 'SUSPENDED']) {
      chefs = [];
      audits = [];
      const { id } = seed({ status });

      const res = await reject(id).expect(409);

      expect(res.body.message).toBe(CHEF_ACTION_NOT_AVAILABLE_MESSAGE);
      expect(chefs[0].status).toBe(status);
      expect(audits).toHaveLength(0);
    }
  });

  it('suspends an approved chef with a reason, and they keep their role', async () => {
    const { id } = seed({ status: 'APPROVED' });
    userRoles.push({ userId: 'chef-user-1', role: 'HOME_CHEF' });

    const res = await suspend(id, 'A complaint is under review.').expect(200);

    expect(res.body.chef.status).toBe('SUSPENDED');
    expect(res.body.chef.rejectionReason).toBe('A complaint is under review.');
    expect(userRoles).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'admin-1',
      action: 'chef.suspended',
      metadata: { from: 'APPROVED', reason: 'A complaint is under review.' },
    });
  });

  it('refuses to suspend anything that is not approved', async () => {
    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED']) {
      chefs = [];
      audits = [];
      const { id } = seed({ status });

      const res = await suspend(id).expect(409);

      expect(res.body.message).toBe(CHEF_ACTION_NOT_AVAILABLE_MESSAGE);
      expect(chefs[0].status).toBe(status);
      expect(audits).toHaveLength(0);
    }
  });

  it('reinstates a suspended chef, clears the reason and logs it', async () => {
    const { id } = seed({ status: 'SUSPENDED', rejectionReason: 'Under review' });

    const res = await reinstate(id).expect(200);

    expect(res.body.chef.status).toBe('APPROVED');
    expect(res.body.chef.rejectionReason).toBeNull();
    expect(audits[0]).toMatchObject({
      actorId: 'admin-1',
      action: 'chef.reinstated',
      metadata: { from: 'SUSPENDED' },
    });
  });

  it('refuses to reinstate anything that is not suspended', async () => {
    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED']) {
      chefs = [];
      audits = [];
      const { id } = seed({ status });

      const res = await reinstate(id).expect(409);

      expect(res.body.message).toBe(CHEF_ACTION_NOT_AVAILABLE_MESSAGE);
      expect(chefs[0].status).toBe(status);
      expect(audits).toHaveLength(0);
    }
  });

  it('will not let an admin review their own profile', async () => {
    const { id } = seed({ userId: 'admin-1' });

    const res = await approve(id).expect(403);

    expect(res.body.message).toBe(OWN_CHEF_PROFILE_MESSAGE);
    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('does not overwrite a change made at the same moment', async () => {
    const { id } = seed();
    beforeUpdateMany = () => {
      chefs[0].status = 'REJECTED';
    };

    const res = await approve(id).expect(409);

    expect(res.body.message).toBe(CHEF_REVIEW_CHANGED_MESSAGE);
    expect(chefs[0].status).toBe('REJECTED');
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rolls the approval back if the audit record cannot be written', async () => {
    const { id } = seed();
    failNextAudit = true;

    const res = await approve(id).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(chefs[0].reviewedAt).toBeNull();
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rolls the approval back if the chef role cannot be granted', async () => {
    const { id } = seed();
    failNextRoleGrant = true;

    await approve(id).expect(500);

    expect(chefs[0].status).toBe('PENDING_APPROVAL');
    expect(userRoles).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });
});