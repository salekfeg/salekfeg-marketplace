import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  PACKAGES_NO_CHEF_MESSAGE,
  PACKAGES_PENDING_MESSAGE,
  PACKAGES_SUSPENDED_MESSAGE,
  PACKAGE_LIMIT_MESSAGE,
  PACKAGE_NOT_FOUND_MESSAGE,
  PACKAGE_NO_CHANGES_MESSAGE,
} from './../src/my-chef/chef-packages.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let profiles: Row[] = [];
let packages: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;

const CHEF_A = 'chef-a-profile';
const CHEF_B = 'chef-b-profile';

const tokenOwner: Record<string, string> = {
  'token-a': 'user-a',
  'token-b': 'user-b',
  'token-none': 'user-none',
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
  chefProfile: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = profiles.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
  },
  chefPackage: {
    findMany: async ({ where, select }: { where: Row; select?: Row }) =>
      packages
        .filter((row) => matchesWhere(row, where))
        .sort(bySortThenName)
        .map((row) => pick(row, select)),
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = packages.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    count: async ({ where }: { where: Row }) =>
      packages.filter((row) => matchesWhere(row, where)).length,
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      const row: Row = {
        id: randomUUID(),
        description: null,
        isActive: true,
        sortOrder: 0,
        ...data,
      };
      packages.push(row);
      return pick(row, select);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const matching = packages.filter((row) => matchesWhere(row, where));
      for (const row of matching) Object.assign(row, data);
      return { count: matching.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const before = packages.length;
      packages = packages.filter((row) => !matchesWhere(row, where));
      return { count: before - packages.length };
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
    const packagesBefore = packages.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      packages = packagesBefore;
      audits = auditsBefore;
      throw error;
    }
  },
};

function addPackage(chefProfileId: string, overrides: Row = {}): Row {
  const row: Row = {
    id: randomUUID(),
    chefProfileId,
    name: 'Dinner party',
    description: null,
    indicativePriceInPence: 25000,
    isActive: true,
    sortOrder: 0,
    ...overrides,
  };
  packages.push(row);
  return row;
}

const valid = { name: 'Dinner party', indicativePriceInPence: 25000 };

describe('Chef packages (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/chef/packages';

  beforeEach(async () => {
    profiles = [
      { id: CHEF_A, userId: 'user-a', status: 'APPROVED' },
      { id: CHEF_B, userId: 'user-b', status: 'APPROVED' },
    ];
    packages = [];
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

    await server().get(BASE).expect(401);
    await server().post(BASE).send(valid).expect(401);
    await server().patch(`${BASE}/${id}`).send({ isActive: false }).expect(401);
    await server().delete(`${BASE}/${id}`).expect(401);

    expect(packages).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('says there is no profile when the user has none, and creates nothing', async () => {
    const id = randomUUID();

    const get = await as(server().get(BASE), 'token-none').expect(404);
    expect(get.body.message).toBe(PACKAGES_NO_CHEF_MESSAGE);
    await as(server().post(BASE), 'token-none').send(valid).expect(404);
    await as(server().patch(`${BASE}/${id}`), 'token-none').send({ isActive: false }).expect(404);
    await as(server().delete(`${BASE}/${id}`), 'token-none').expect(404);

    expect(packages).toHaveLength(0);
  });

  it("lists the chef's own packages, hidden ones included, in every status, and nobody else's", async () => {
    addPackage(CHEF_A, { name: 'Hidden one', isActive: false });
    addPackage(CHEF_A, { name: 'Dinner party' });
    addPackage(CHEF_B, { name: 'Other chef package' });

    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED']) {
      profiles[0].status = status;

      const res = await as(server().get(BASE)).expect(200);

      expect(res.body.packages.map((p: { name: string }) => p.name)).toEqual([
        'Dinner party',
        'Hidden one',
      ]);
      expect(JSON.stringify(res.body)).not.toContain('Other chef package');
      expect(JSON.stringify(res.body)).not.toContain('chefProfileId');
    }
  });

  it('creates a package in the chef profile, in pence, visible by default, and logs it', async () => {
    const res = await as(server().post(BASE))
      .send({ ...valid, name: '  Dinner party  ', description: 'Five courses.' })
      .expect(201);

    expect(res.body.chefPackage).toEqual({
      id: expect.any(String),
      name: 'Dinner party',
      description: 'Five courses.',
      indicativePriceInPence: 25000,
      isActive: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('chefProfileId');
    expect(packages).toHaveLength(1);
    expect(packages[0].chefProfileId).toBe(CHEF_A);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.package_created',
      targetType: 'chef_package',
      targetId: packages[0].id,
      metadata: { chefProfileId: CHEF_A },
    });
  });

  it('rejects extra fields, bad names and bad prices, and creates nothing', async () => {
    await as(server().post(BASE)).send({ ...valid, chefProfileId: CHEF_B }).expect(400);
    await as(server().post(BASE)).send({ ...valid, sortOrder: 1 }).expect(400);
    await as(server().post(BASE)).send({ ...valid, id: randomUUID() }).expect(400);
    await as(server().post(BASE)).send({ ...valid, name: 'A' }).expect(400);
    await as(server().post(BASE)).send({ indicativePriceInPence: 25000 }).expect(400);

    for (const price of [0, -5, 1_000_001, 8.5, '250', null]) {
      await as(server().post(BASE)).send({ ...valid, indicativePriceInPence: price }).expect(400);
    }
    await as(server().post(BASE)).send({ name: 'Dinner party' }).expect(400);

    expect(packages).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('lets a chef add packages while a draft, rejected or approved, which they need before submitting', async () => {
    for (const status of ['DRAFT', 'REJECTED', 'APPROVED']) {
      packages = [];
      profiles[0].status = status;

      await as(server().post(BASE)).send(valid).expect(201);

      expect(packages).toHaveLength(1);
    }
  });

  it('refuses to change packages while the profile is pending review or suspended', async () => {
    const existing = addPackage(CHEF_A);
    const cases: Array<[string, string]> = [
      ['PENDING_APPROVAL', PACKAGES_PENDING_MESSAGE],
      ['SUSPENDED', PACKAGES_SUSPENDED_MESSAGE],
    ];

    for (const [status, message] of cases) {
      profiles[0].status = status;

      const create = await as(server().post(BASE)).send(valid).expect(409);
      expect(create.body.message).toBe(message);
      await as(server().patch(`${BASE}/${existing.id}`)).send({ name: 'Changed' }).expect(409);
      await as(server().delete(`${BASE}/${existing.id}`)).expect(409);
    }

    expect(packages).toHaveLength(1);
    expect(packages[0].name).toBe('Dinner party');
    expect(audits).toHaveLength(0);
  });

  it('stops at 10 packages, counting hidden ones, and does not count another chef\'s', async () => {
    for (let i = 1; i <= 10; i++) {
      addPackage(CHEF_A, { name: `Package ${i}`, isActive: i % 2 === 0 });
    }

    const res = await as(server().post(BASE)).send(valid).expect(409);

    expect(res.body.message).toBe(PACKAGE_LIMIT_MESSAGE);
    expect(packages).toHaveLength(10);

    await as(server().post(BASE), 'token-b').send(valid).expect(201);
  });

  it('updates a package and logs the field names but never the values', async () => {
    const existing = addPackage(CHEF_A);

    const res = await as(server().patch(`${BASE}/${existing.id}`))
      .send({ name: 'Party deluxe', indicativePriceInPence: 30000 })
      .expect(200);

    expect(res.body.chefPackage).toMatchObject({
      name: 'Party deluxe',
      indicativePriceInPence: 30000,
    });
    expect(packages[0]).toMatchObject({ name: 'Party deluxe', indicativePriceInPence: 30000 });
    expect(audits[0]).toMatchObject({
      action: 'chef.package_updated',
      metadata: { chefProfileId: CHEF_A, fields: 'name,indicativePriceInPence' },
    });
    expect(JSON.stringify(audits)).not.toContain('Party deluxe');
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('30000');
  });

  it('hides and shows a package with isActive', async () => {
    const existing = addPackage(CHEF_A);

    const hidden = await as(server().patch(`${BASE}/${existing.id}`)).send({ isActive: false }).expect(200);
    expect(hidden.body.chefPackage.isActive).toBe(false);
    expect(packages[0].isActive).toBe(false);

    const shown = await as(server().patch(`${BASE}/${existing.id}`)).send({ isActive: true }).expect(200);
    expect(shown.body.chefPackage.isActive).toBe(true);
    expect(audits[0]).toMatchObject({ metadata: { fields: 'isActive' } });
  });

  it('refuses empty or invalid edits and changes nothing', async () => {
    const existing = addPackage(CHEF_A);
    const url = `${BASE}/${existing.id}`;

    const empty = await as(server().patch(url)).send({}).expect(400);
    expect(empty.body.message).toBe(PACKAGE_NO_CHANGES_MESSAGE);
    await as(server().patch(url)).send({ name: null }).expect(400);
    await as(server().patch(url)).send({ indicativePriceInPence: 0 }).expect(400);
    await as(server().patch(url)).send({ indicativePriceInPence: 8.5 }).expect(400);
    await as(server().patch(url)).send({ isActive: 'yes' }).expect(400);
    await as(server().patch(url)).send({ chefProfileId: CHEF_B }).expect(400);

    expect(packages[0]).toMatchObject({ name: 'Dinner party', indicativePriceInPence: 25000, isActive: true });
    expect(audits).toHaveLength(0);
  });

  it('clears a description when it is sent blank', async () => {
    const existing = addPackage(CHEF_A, { description: 'Five courses.' });

    await as(server().patch(`${BASE}/${existing.id}`)).send({ description: '   ' }).expect(200);

    expect(packages[0].description).toBeNull();
  });

  it("keeps another chef's packages untouchable, with the same 404 as a missing one", async () => {
    const theirs = addPackage(CHEF_B, { name: 'Their package' });

    const edit = await as(server().patch(`${BASE}/${theirs.id}`)).send({ name: 'Mine now' }).expect(404);
    const remove = await as(server().delete(`${BASE}/${theirs.id}`)).expect(404);
    const missing = await as(server().delete(`${BASE}/${randomUUID()}`)).expect(404);
    await as(server().delete(`${BASE}/not-a-uuid`)).expect(400);

    expect(edit.body.message).toBe(PACKAGE_NOT_FOUND_MESSAGE);
    expect(remove.body.message).toBe(PACKAGE_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(PACKAGE_NOT_FOUND_MESSAGE);
    expect(packages[0].name).toBe('Their package');
    expect(audits).toHaveLength(0);
  });

  it('deletes a package and logs it', async () => {
    const existing = addPackage(CHEF_A);

    const res = await as(server().delete(`${BASE}/${existing.id}`)).expect(200);

    expect(res.body).toEqual({ message: 'Package deleted' });
    expect(packages).toHaveLength(0);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.package_deleted',
      targetId: existing.id,
    });
  });

  it('rolls package creation back if the audit record cannot be written', async () => {
    failNextAudit = true;

    const res = await as(server().post(BASE)).send(valid).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(packages).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rolls a deletion back if the audit record cannot be written', async () => {
    const existing = addPackage(CHEF_A);
    failNextAudit = true;

    await as(server().delete(`${BASE}/${existing.id}`)).expect(500);

    expect(packages).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });
});