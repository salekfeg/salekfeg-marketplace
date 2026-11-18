import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// A small in-memory stand-in for the sessions table, so these tests can prove
// that one user really cannot touch another user's rows.
interface Row {
  id: string;
  userId: string;
  token: string;
  tokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}

const A1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const B1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const UNKNOWN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const users: Record<string, unknown> = {
  'user-a': {
    id: 'user-a',
    email: 'a@example.com',
    firstName: 'Ada',
    lastName: 'A',
    passwordHash: '$argon2id$never-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }],
  },
  'user-b': {
    id: 'user-b',
    email: 'b@example.com',
    firstName: 'Bola',
    lastName: 'B',
    passwordHash: '$argon2id$never-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }],
  },
};

function row(id: string, userId: string, token: string, agent: string, ip: string): Row {
  return {
    id,
    userId,
    token,
    tokenHash: hashToken(token),
    userAgent: agent,
    ipAddress: ip,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    lastUsedAt: new Date(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  };
}

describe('Your sessions: ownership (e2e, in-memory store)', () => {
  let app: INestApplication<App>;
  let store: Row[];

  const prismaMock = {
    session: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) => {
        const found = store.find((r) => r.tokenHash === where.tokenHash);
        return found ? { ...found, user: users[found.userId] } : null;
      },
      findMany: async ({
        where,
        select,
      }: {
        where: { userId: string };
        select: Record<string, boolean>;
      }) =>
        store
          .filter((r) => r.userId === where.userId && r.expiresAt.getTime() > Date.now())
          .map((r) =>
            Object.fromEntries(
              Object.keys(select)
                .filter((key) => select[key])
                .map((key) => [key, (r as unknown as Record<string, unknown>)[key]]),
            ),
          ),
      update: async () => ({}),
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const before = store.length;
        store = store.filter(
          (r) =>
            !Object.entries(where).every(
              ([key, value]) => (r as unknown as Record<string, unknown>)[key] === value,
            ),
        );
        return { count: before - store.length };
      },
    },
  };

  beforeEach(async () => {
    store = [
      row(A1, 'user-a', 'a-token-1', 'Chrome on Windows', '203.0.113.1'),
      row(A2, 'user-a', 'a-token-2', 'Safari on iPhone', '203.0.113.2'),
      row(B1, 'user-b', 'b-token-1', 'Firefox on Linux', '198.51.100.7'),
    ];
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

  const asUserA = (call: request.Test, token = 'a-token-1') =>
    call.set('Cookie', `salekfeg_session=${token}`);

  it('lists only my own sessions, flags the current one, and never shows token hashes', async () => {
    const res = await asUserA(request(app.getHttpServer()).get('/auth/sessions')).expect(200);

    const ids = res.body.sessions.map((s: { id: string }) => s.id).sort();
    expect(ids).toEqual([A1, A2]);
    expect(ids).not.toContain(B1);

    const current = res.body.sessions.filter((s: { current: boolean }) => s.current);
    expect(current).toHaveLength(1);
    expect(current[0].id).toBe(A1);

    const text = JSON.stringify(res.body);
    expect(text).not.toContain('tokenHash');
    expect(text).not.toContain('a-token');
    expect(text).not.toContain(hashToken('a-token-1'));
  });

  it('refuses to list sessions when not logged in', async () => {
    await request(app.getHttpServer()).get('/auth/sessions').expect(401);
  });

  it('lets me end my own other session, and that session stops working', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=a-token-2')
      .expect(200);

    await asUserA(request(app.getHttpServer()).delete(`/auth/sessions/${A2}`)).expect(200);

    expect(store.map((r) => r.id)).not.toContain(A2);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=a-token-2')
      .expect(401);
  });

  it("will not let me end someone else's session, and it stays alive", async () => {
    const res = await asUserA(
      request(app.getHttpServer()).delete(`/auth/sessions/${B1}`),
    ).expect(404);

    expect(res.body.message).toBe('Session not found');
    expect(store.map((r) => r.id)).toContain(B1);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=b-token-1')
      .expect(200);
  });

  it('gives the identical answer for a session that does not exist', async () => {
    const someoneElses = await asUserA(
      request(app.getHttpServer()).delete(`/auth/sessions/${B1}`),
    ).expect(404);
    const unknown = await asUserA(
      request(app.getHttpServer()).delete(`/auth/sessions/${UNKNOWN}`),
    ).expect(404);

    expect(unknown.body.message).toBe(someoneElses.body.message);
    expect(unknown.body.error).toBe(someoneElses.body.error);
  });

  it('rejects an id that is not a valid UUID', async () => {
    await asUserA(request(app.getHttpServer()).delete('/auth/sessions/not-a-uuid')).expect(400);
  });

  it('clears the cookie when I end the session I am using', async () => {
    const res = await asUserA(
      request(app.getHttpServer()).delete(`/auth/sessions/${A1}`),
    ).expect(200);

    const raw: unknown = res.headers['set-cookie'];
    const cookies = Array.isArray(raw) ? raw.map(String) : [];
    const cleared = cookies.find((c) => c.startsWith('salekfeg_session='));
    expect(cleared).toContain('Expires=Thu, 01 Jan 1970');

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=a-token-1')
      .expect(401);
  });

  it('refuses to end any session when not logged in, and changes nothing', async () => {
    await request(app.getHttpServer()).delete(`/auth/sessions/${A1}`).expect(401);

    expect(store).toHaveLength(3);
  });
});
