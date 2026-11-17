import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AllExceptionsFilter } from './../src/common/all-exceptions.filter.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database. PrismaService is replaced by a mock.
describe('API (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  const queryRaw = vi.fn();

  beforeEach(async () => {
    queryRaw.mockReset();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: queryRaw })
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

  it('GET / returns the starter message', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('GET /health returns ok when the database answers', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('up');
  });

  it('GET /health returns a safe 503 and leaks no internal details', async () => {
    queryRaw.mockRejectedValue(
      new Error('password authentication failed for user salekfeg'),
    );

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    expect(res.body).toMatchObject({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database is unavailable',
      path: '/health',
    });
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('unknown routes return the standard 404 error shape', async () => {
    const res = await request(app.getHttpServer()).get('/nope').expect(404);

    expect(res.body).toMatchObject({
      statusCode: 404,
      error: 'Not Found',
      path: '/nope',
    });
    expect(typeof res.body.timestamp).toBe('string');
  });
});
