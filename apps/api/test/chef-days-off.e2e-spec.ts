import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  addDays,
  fromDateColumn,
  todayInLondon,
  toDateColumn,
} from './../src/common/dates.js';
import {
  DAY_OFF_DUPLICATE_MESSAGE,
  DAY_OFF_LIMIT_MESSAGE,
  DAY_OFF_NOT_FOUND_MESSAGE,
  DAY_OFF_NOT_REAL_MESSAGE,
  DAY_OFF_NO_CHEF_MESSAGE,
  DAY_OFF_PAST_MESSAGE,
  DAY_OFF_PENDING_MESSAGE,
  DAY_OFF_SUSPENDED_MESSAGE,
  DAY_OFF_TOO_FAR_MESSAGE,
} from './../src/my-chef/chef-days-off.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by an in-memory
// store that supports rolling a transaction back, so we can prove the "all or nothing" rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

let profiles: Row[] = [];
let blocked: Row[] = [];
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

// Understands the three kinds of condition the service uses: the chef, an exact date, and "from this date on".
function matchesBlocked(row: Row, where: Row): boolean {
  if (where.chefProfileId !== undefined && row.chefProfileId !== where.chefProfileId) {
    return false;
  }
  const date = where.date;
  if (date instanceof Date) return row.date.getTime() === date.getTime();
  if (date && date.gte instanceof Date) return row.date.getTime() >= date.gte.getTime();
  return true;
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
    findUnique: async ({ where }: { where: Row }) => {
      const found = profiles.find((row) =>
        Object.entries(where).every(([key, value]) => row[key] === value),
      );
      return found ? { id: found.id, status: found.status } : null;
    },
  },
  chefBlockedDate: {
    findMany: async ({ where }: { where: Row }) =>
      blocked
        .filter((row) => matchesBlocked(row, where))
        .sort((a, b) => a.date.getTime() - b.date.getTime())
        .map((row) => ({ date: row.date })),
    count: async ({ where }: { where: Row }) =>
      blocked.filter((row) => matchesBlocked(row, where)).length,
    create: async ({ data }: { data: Row }) => {
      if (
        blocked.some(
          (row) =>
            row.chefProfileId === data.chefProfileId &&
            row.date.getTime() === data.date.getTime(),
        )
      ) {
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }
      const row: Row = { id: randomUUID(), createdAt: new Date(), ...data };
      blocked.push(row);
      return { id: row.id };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const before = blocked.length;
      blocked = blocked.filter((row) => !matchesBlocked(row, where));
      return { count: before - blocked.length };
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
    const blockedBefore = blocked.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      blocked = blockedBefore;
      audits = auditsBefore;
      throw error;
    }
  },
};

const today = () => todayInLondon(new Date());
const inDays = (days: number) => addDays(today(), days);

function addBlocked(chefProfileId: string, date: string): Row {
  const row: Row = { id: randomUUID(), chefProfileId, date: toDateColumn(date), createdAt: new Date() };
  blocked.push(row);
  return row;
}

describe('Chef days off (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/chef/days-off';

  beforeEach(async () => {
    profiles = [
      { id: CHEF_A, userId: 'user-a', status: 'APPROVED' },
      { id: CHEF_B, userId: 'user-b', status: 'APPROVED' },
    ];
    blocked = [];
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
    await server().get(BASE).expect(401);
    await server().post(BASE).send({ date: inDays(5) }).expect(401);
    await server().delete(`${BASE}/${inDays(5)}`).expect(401);

    expect(blocked).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('says there is no profile when the user has none, and creates nothing', async () => {
    const get = await as(server().get(BASE), 'token-none').expect(404);
    expect(get.body.message).toBe(DAY_OFF_NO_CHEF_MESSAGE);
    await as(server().post(BASE), 'token-none').send({ date: inDays(5) }).expect(404);
    await as(server().delete(`${BASE}/${inDays(5)}`), 'token-none').expect(404);

    expect(blocked).toHaveLength(0);
  });

  it("lists the chef's upcoming days off in order as plain dates, leaving out past days and other chefs, in every status", async () => {
    addBlocked(CHEF_A, inDays(10));
    addBlocked(CHEF_A, inDays(2));
    addBlocked(CHEF_A, inDays(-3));
    addBlocked(CHEF_B, inDays(5));

    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED']) {
      profiles[0].status = status;

      const res = await as(server().get(BASE)).expect(200);

      expect(res.body).toEqual({ dates: [inDays(2), inDays(10)] });
    }
  });

  it('blocks a day, stores it for this chef, and logs it without the date', async () => {
    const date = inDays(30);

    const res = await as(server().post(BASE)).send({ date }).expect(201);

    expect(res.body).toEqual({ date });
    expect(blocked).toHaveLength(1);
    expect(blocked[0].chefProfileId).toBe(CHEF_A);
    expect(fromDateColumn(blocked[0].date)).toBe(date);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.day_off_added',
      targetType: 'chef_blocked_date',
      metadata: { chefProfileId: CHEF_A },
    });
    expect(JSON.stringify(audits)).not.toContain(date);
  });

  it('accepts today and the last allowed day', async () => {
    await as(server().post(BASE)).send({ date: today() }).expect(201);
    await as(server().post(BASE)).send({ date: inDays(365) }).expect(201);

    expect(blocked).toHaveLength(2);
  });

  it('rejects dates that are malformed, impossible, in the past or too far ahead, and extra fields, and stores nothing', async () => {
    const real = await as(server().post(BASE)).send({ date: '2026-02-30' }).expect(400);
    expect(real.body.message).toBe(DAY_OFF_NOT_REAL_MESSAGE);

    const past = await as(server().post(BASE)).send({ date: inDays(-1) }).expect(400);
    expect(past.body.message).toBe(DAY_OFF_PAST_MESSAGE);

    const far = await as(server().post(BASE)).send({ date: inDays(366) }).expect(400);
    expect(far.body.message).toBe(DAY_OFF_TOO_FAR_MESSAGE);

    await as(server().post(BASE)).send({ date: '25/12/2026' }).expect(400);
    await as(server().post(BASE)).send({ date: 123 }).expect(400);
    await as(server().post(BASE)).send({}).expect(400);
    await as(server().post(BASE)).send({ date: inDays(5), chefProfileId: CHEF_B }).expect(400);

    expect(blocked).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('refuses a duplicate day for the same chef, but allows the same day for another chef', async () => {
    addBlocked(CHEF_A, inDays(7));

    const res = await as(server().post(BASE)).send({ date: inDays(7) }).expect(409);
    expect(res.body.message).toBe(DAY_OFF_DUPLICATE_MESSAGE);
    expect(blocked).toHaveLength(1);

    await as(server().post(BASE), 'token-b').send({ date: inDays(7) }).expect(201);
    expect(blocked).toHaveLength(2);
  });

  it('stops at 100 upcoming days off, and does not count past days', async () => {
    for (let i = 1; i <= 99; i++) addBlocked(CHEF_A, inDays(i));
    for (let i = 1; i <= 5; i++) addBlocked(CHEF_A, inDays(-i));

    await as(server().post(BASE)).send({ date: inDays(100) }).expect(201);

    const res = await as(server().post(BASE)).send({ date: inDays(101) }).expect(409);
    expect(res.body.message).toBe(DAY_OFF_LIMIT_MESSAGE);
    expect(blocked).toHaveLength(105);
  });

  it('refuses to change days off while the profile is pending review or suspended', async () => {
    addBlocked(CHEF_A, inDays(7));
    const cases: Array<[string, string]> = [
      ['PENDING_APPROVAL', DAY_OFF_PENDING_MESSAGE],
      ['SUSPENDED', DAY_OFF_SUSPENDED_MESSAGE],
    ];

    for (const [status, message] of cases) {
      profiles[0].status = status;

      const add = await as(server().post(BASE)).send({ date: inDays(9) }).expect(409);
      expect(add.body.message).toBe(message);
      await as(server().delete(`${BASE}/${inDays(7)}`)).expect(409);
    }

    expect(blocked).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });

  it('lets a chef block days while a draft, rejected or approved', async () => {
    for (const status of ['DRAFT', 'REJECTED', 'APPROVED']) {
      blocked = [];
      profiles[0].status = status;

      await as(server().post(BASE)).send({ date: inDays(5) }).expect(201);

      expect(blocked).toHaveLength(1);
    }
  });

  it('removes a blocked day and logs it', async () => {
    addBlocked(CHEF_A, inDays(7));

    const res = await as(server().delete(`${BASE}/${inDays(7)}`)).expect(200);

    expect(res.body).toEqual({ message: 'Day off removed' });
    expect(blocked).toHaveLength(0);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.day_off_removed',
      metadata: { chefProfileId: CHEF_A },
    });
  });

  it("gives the same 404 for a day that is not blocked and for another chef's day, and 400 for a bad date", async () => {
    addBlocked(CHEF_B, inDays(7));

    const theirs = await as(server().delete(`${BASE}/${inDays(7)}`)).expect(404);
    const missing = await as(server().delete(`${BASE}/${inDays(9)}`)).expect(404);
    expect(theirs.body.message).toBe(DAY_OFF_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(DAY_OFF_NOT_FOUND_MESSAGE);

    await as(server().delete(`${BASE}/not-a-date`)).expect(400);
    const impossible = await as(server().delete(`${BASE}/2026-02-30`)).expect(400);
    expect(impossible.body.message).toBe(DAY_OFF_NOT_REAL_MESSAGE);

    expect(blocked).toHaveLength(1);
    expect(blocked[0].chefProfileId).toBe(CHEF_B);
    expect(audits).toHaveLength(0);
  });

  it('rolls blocking a day back if the audit record cannot be written', async () => {
    failNextAudit = true;

    const res = await as(server().post(BASE)).send({ date: inDays(5) }).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(blocked).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rolls removing a day back if the audit record cannot be written', async () => {
    addBlocked(CHEF_A, inDays(7));
    failNextAudit = true;

    await as(server().delete(`${BASE}/${inDays(7)}`)).expect(500);

    expect(blocked).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });
});