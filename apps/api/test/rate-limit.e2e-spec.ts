import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AllExceptionsFilter } from './../src/common/all-exceptions.filter.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by a mock.
describe('Rate limiting (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  const create = vi.fn();
  const queryRaw = vi.fn();

  const valid = {
    email: 'ada@example.com',
    password: 'a-long-enough-password',
    firstName: 'Ada',
    lastName: 'Obi',
  };

  // Uses up the whole registration allowance (5 requests).
  async function useUpRegistrationAllowance() {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(valid)
        .expect(202);
    }
  }

  beforeEach(async () => {
    create.mockReset();
    create.mockResolvedValue({ id: 'new-user-id' });
    queryRaw.mockReset();
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    // A fresh app per test means fresh counters per test.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ user: { create }, $queryRaw: queryRaw })
      .compile();

    app = moduleFixture.createNestApplication();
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

  it('blocks the 6th registration from the same address', async () => {
    await useUpRegistrationAllowance();

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(valid)
      .expect(429);

    // The blocked request never reached the registration code.
    expect(create).toHaveBeenCalledTimes(5);
  });

  it('returns the standard error shape when blocked', async () => {
    await useUpRegistrationAllowance();

    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send(valid)
      .expect(429);

    expect(res.body).toMatchObject({ statusCode: 429, path: '/auth/register' });
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('does not block other routes while registration is limited', async () => {
    await useUpRegistrationAllowance();

    await request(app.getHttpServer()).get('/health').expect(200);
  });
});
