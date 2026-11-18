import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests build the app the same way main.ts does: through configureApp.
// The database is replaced by a mock.
describe('Real app setup (configureApp, database mocked)', () => {
  let app: INestApplication<App>;
  const findUnique = vi.fn();

  const user = {
    id: 'u1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Obi',
    passwordHash: '$argon2id$never-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }],
  };

  beforeEach(async () => {
    findUnique.mockReset();
    findUnique.mockImplementation(
      async ({ where }: { where: { tokenHash: string } }) =>
        where.tokenHash === hashToken('valid-token')
          ? {
              id: 's1',
              expiresAt: new Date(Date.now() + 60 * 60 * 1000),
              lastUsedAt: new Date(),
              user,
            }
          : null,
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        session: { findUnique, update: vi.fn(), deleteMany: vi.fn() },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  it('main.ts is not empty and sets the app up through configureApp', () => {
    const mainTs = readFileSync(
      new URL('../src/main.ts', import.meta.url),
      'utf8',
    );

    expect(mainTs).toContain('configureApp(app)');
    expect(mainTs).toContain('app.listen');
  });

  it('a session cookie authenticates /auth/me (the cookie parser is on)', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=valid-token')
      .expect(200);

    expect(res.body.user.email).toBe('ada@example.com');
    expect(JSON.stringify(res.body)).not.toContain('argon2id');
  });

  it('an unknown cookie token is refused', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'salekfeg_session=forged-token')
      .expect(401);
  });

  it('sends security headers and hides the framework', async () => {
    const res = await request(app.getHttpServer()).get('/').expect(200);

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('lets our website send cookies, and says so for CORS', async () => {
    const res = await request(app.getHttpServer())
      .get('/')
      .set('Origin', 'http://localhost:3000')
      .expect(200);

    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});
