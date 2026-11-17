import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { INVALID_LOGIN_MESSAGE } from './../src/auth/auth.service.js';
import { PasswordService } from './../src/auth/password.service.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { AllExceptionsFilter } from './../src/common/all-exceptions.filter.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by a mock.
describe('Login and logout (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  let userHash: string;
  const findUnique = vi.fn();
  const sessionCreate = vi.fn();
  const sessionDeleteMany = vi.fn();
  const PASSWORD = 'correct-password-123';

  function storedUser(overrides: Record<string, unknown> = {}) {
    return {
      id: 'u1',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Obi',
      passwordHash: userHash,
      status: 'ACTIVE',
      roles: [{ role: 'CUSTOMER' }],
      ...overrides,
    };
  }

  function cookiesOf(res: request.Response): string[] {
    const raw: unknown = res.headers['set-cookie'];
    if (Array.isArray(raw)) {
      return raw.map(String);
    }
    return raw ? [String(raw)] : [];
  }

  beforeAll(async () => {
    userHash = await new PasswordService().hash(PASSWORD);
  });

  beforeEach(async () => {
    findUnique.mockReset();
    sessionCreate.mockReset();
    sessionDeleteMany.mockReset();
    findUnique.mockResolvedValue(storedUser());
    sessionCreate.mockResolvedValue({ id: 's1' });
    sessionDeleteMany.mockResolvedValue({ count: 1 });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    // A fresh app per test means fresh rate-limit counters per test.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        user: { findUnique },
        session: { create: sessionCreate, deleteMany: sessionDeleteMany },
      })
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

  it('logs in: sets a safe cookie, stores only the token hash, returns no token', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: '  Ada@Example.COM ', password: PASSWORD })
      .expect(200);

    expect(res.body).toEqual({
      user: {
        id: 'u1',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Obi',
        roles: ['CUSTOMER'],
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('argon2id');
    expect(findUnique.mock.calls[0][0].where.email).toBe('ada@example.com');

    const cookie = cookiesOf(res).find((c) => c.startsWith('salekfeg_session='));
    expect(cookie).toBeDefined();
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');

    const token = decodeURIComponent(cookie!.split(';')[0].split('=')[1]);
    const storedHash = sessionCreate.mock.calls[0][0].data.tokenHash;
    expect(storedHash).toBe(hashToken(token));
    expect(storedHash).not.toBe(token);
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it('rejects a wrong password with the generic message and no cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'ada@example.com', password: 'wrong-password-123' })
      .expect(401);

    expect(res.body.message).toBe(INVALID_LOGIN_MESSAGE);
    expect(cookiesOf(res)).toEqual([]);
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('gives the identical reply for an unknown email', async () => {
    findUnique.mockResolvedValue(null);

    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD })
      .expect(401);

    expect(res.body.message).toBe(INVALID_LOGIN_MESSAGE);
    expect(cookiesOf(res)).toEqual([]);
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('rejects extra fields such as role', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'ada@example.com', password: PASSWORD, role: 'ADMIN' })
      .expect(400);

    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('logs out: deletes the session by token hash and clears the cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', 'salekfeg_session=my-token')
      .expect(200);

    expect(sessionDeleteMany).toHaveBeenCalledWith({
      where: { tokenHash: hashToken('my-token') },
    });
    const cleared = cookiesOf(res).find((c) => c.startsWith('salekfeg_session='));
    expect(cleared).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('logout still succeeds without a session and touches nothing', async () => {
    await request(app.getHttpServer()).post('/auth/logout').expect(200);

    expect(sessionDeleteMany).not.toHaveBeenCalled();
  });

  it('logout accepts a Bearer token for future mobile use', async () => {
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', 'Bearer mobile-token')
      .expect(200);

    expect(sessionDeleteMany).toHaveBeenCalledWith({
      where: { tokenHash: hashToken('mobile-token') },
    });
  });

  it('blocks the 11th login attempt from the same address', async () => {
    findUnique.mockResolvedValue(null);

    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'guess@example.com', password: PASSWORD })
        .expect(401);
    }

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'guess@example.com', password: PASSWORD })
      .expect(429);
  });
});
