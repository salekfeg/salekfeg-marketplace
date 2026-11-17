import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AUTH_REQUIRED_MESSAGE } from './../src/auth/session-auth.guard.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { AllExceptionsFilter } from './../src/common/all-exceptions.filter.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by a mock.
describe('GET /auth/me (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  const findUnique = vi.fn();
  const update = vi.fn();
  const deleteMany = vi.fn();

  const user = {
    id: 'u1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Obi',
    passwordHash: '$argon2id$this-must-never-appear-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }, { role: 'HOME_CHEF' }],
  };

  function session(overrides: Record<string, unknown> = {}) {
    return {
      id: 's1',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastUsedAt: new Date(),
      user,
      ...overrides,
    };
  }

  // Only the token "valid-token" belongs to a session.
  function onlyValidTokenHasASession(stored = session()) {
    findUnique.mockImplementation(
      async ({ where }: { where: { tokenHash: string } }) =>
        where.tokenHash === hashToken('valid-token') ? stored : null,
    );
  }

  beforeEach(async () => {
    findUnique.mockReset();
    update.mockReset();
    deleteMany.mockReset();
    onlyValidTokenHasASession();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ session: { findUnique, update, deleteMany } })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  it('returns the user for a valid session cookie and never the password hash', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=valid-token')
      .expect(200);

    expect(res.body).toEqual({
      user: {
        id: 'u1',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Obi',
        roles: ['CUSTOMER', 'HOME_CHEF'],
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('argon2id');
  });

  it('accepts a Bearer token for future mobile use', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
  });

  it('rejects a request with no session in the standard error shape', async () => {
    const res = await request(app.getHttpServer()).get('/auth/me').expect(401);

    expect(res.body).toMatchObject({
      statusCode: 401,
      message: AUTH_REQUIRED_MESSAGE,
      path: '/auth/me',
    });
  });

  it('rejects an unknown token with the identical message', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=forged-token')
      .expect(401);

    expect(res.body.message).toBe(AUTH_REQUIRED_MESSAGE);
  });

  it('rejects an expired session and deletes it', async () => {
    onlyValidTokenHasASession(
      session({ expiresAt: new Date(Date.now() - 1000) }),
    );

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=valid-token')
      .expect(401);

    expect(res.body.message).toBe(AUTH_REQUIRED_MESSAGE);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 's1' } });
  });

  it('rejects a session whose user has been suspended', async () => {
    onlyValidTokenHasASession(
      session({ user: { ...user, status: 'SUSPENDED' } }),
    );

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=valid-token')
      .expect(401);

    expect(res.body.message).toBe(AUTH_REQUIRED_MESSAGE);
  });
});
