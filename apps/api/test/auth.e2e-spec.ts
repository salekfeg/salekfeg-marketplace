import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { REGISTRATION_MESSAGE } from './../src/auth/auth.service.js';
import { AllExceptionsFilter } from './../src/common/all-exceptions.filter.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by a mock.
describe('POST /auth/register (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  const create = vi.fn();

  const valid = {
    email: 'ada@example.com',
    password: 'a-long-enough-password',
    firstName: 'Ada',
    lastName: 'Obi',
  };

  beforeEach(async () => {
    create.mockReset();
    create.mockResolvedValue({ id: 'new-user-id' });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ user: { create } })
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

  it('creates a customer with a hashed password and returns no user data', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send(valid)
      .expect(202);

    expect(res.body).toEqual({ message: REGISTRATION_MESSAGE });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.email).toBe('ada@example.com');
    expect(data.passwordHash).toMatch(/^\$argon2id\$/);
    expect(data.passwordHash).not.toContain(valid.password);
    expect(data.password).toBeUndefined();
    expect(data.roles).toEqual({ create: { role: 'CUSTOMER' } });
  });

  it('lowercases and trims the email before saving', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...valid, email: '  Ada@Example.COM ' })
      .expect(202);

    expect(create.mock.calls[0][0].data.email).toBe('ada@example.com');
  });

  it('rejects an attempt to register as an admin and creates nothing', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...valid, role: 'ADMIN' })
      .expect(400);

    expect(res.body.statusCode).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a password that is too short and creates nothing', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...valid, password: 'short' })
      .expect(400);

    expect(create).not.toHaveBeenCalled();
  });

  it('gives the same reply when the email is already registered', async () => {
    create.mockRejectedValue({ code: 'P2002' });

    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send(valid)
      .expect(202);

    expect(res.body).toEqual({ message: REGISTRATION_MESSAGE });
  });

  it('returns a generic 500 and leaks nothing on an unexpected database error', async () => {
    create.mockRejectedValue(new Error('secret database detail: password=hunter2'));

    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send(valid)
      .expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });
});
