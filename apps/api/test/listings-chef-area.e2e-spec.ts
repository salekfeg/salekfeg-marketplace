import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Records what the public chef list asks the database for, so we can check the area is cleaned up first.
type ChefQuery = { where: { serviceAreas?: { has: string } } };
const seen: ChefQuery[] = [];

describe('Public chef search: service areas (e2e, database mocked)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    seen.length = 0;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        chefProfile: {
          findMany: async (query: ChefQuery) => {
            seen.push(query);
            return [];
          },
          count: async () => 0,
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('looks areas up with the cleaned-up spelling, whatever capitals the visitor typed', async () => {
    await request(app.getHttpServer()).get('/chefs?area=manchester').expect(200);
    await request(app.getHttpServer()).get('/chefs?area=MANCHESTER').expect(200);

    expect(seen[0].where.serviceAreas).toEqual({ has: 'Manchester' });
    expect(seen[1].where.serviceAreas).toEqual({ has: 'Manchester' });
  });

  it('cleans hyphenated and multi-word areas', async () => {
    await request(app.getHttpServer()).get('/chefs?area=stoke-on-trent').expect(200);
    await request(app.getHttpServer()).get('/chefs?area=GREATER%20%20MANCHESTER').expect(200);

    expect(seen[0].where.serviceAreas).toEqual({ has: 'Stoke-on-Trent' });
    expect(seen[1].where.serviceAreas).toEqual({ has: 'Greater Manchester' });
  });

  it('does not filter by area when none is given', async () => {
    await request(app.getHttpServer()).get('/chefs').expect(200);

    expect(seen[0].where.serviceAreas).toBeUndefined();
  });
});