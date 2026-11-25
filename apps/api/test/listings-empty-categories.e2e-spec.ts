import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// The database already leaves out hidden dishes. This returns what it would return, including
// categories whose dishes were all hidden or that never had any, and checks the API drops them.
const restaurant = {
  id: 'r1',
  name: 'Sample Kitchen',
  slug: 'sample-kitchen',
  description: null,
  cuisines: ['Nigerian'],
  city: 'Manchester',
  imageUrl: null,
  addressLine: null,
  postcode: null,
  categories: [
    {
      id: 'c1',
      name: 'Rice dishes',
      items: [
        {
          id: 'm1',
          name: 'Jollof rice',
          description: null,
          priceInPence: 850,
          availability: 'AVAILABLE',
          imageUrl: null,
        },
      ],
    },
    { id: 'c2', name: 'Only hidden dishes', items: [] },
    { id: 'c3', name: 'Brand new and empty', items: [] },
  ],
};

describe('Public restaurant page: empty categories (e2e, database mocked)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ restaurant: { findFirst: async () => restaurant } })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('leaves out categories that have no visible dishes', async () => {
    const res = await request(app.getHttpServer())
      .get('/restaurants/sample-kitchen')
      .expect(200);

    expect(res.body.categories.map((c: { name: string }) => c.name)).toEqual([
      'Rice dishes',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('Only hidden dishes');
    expect(JSON.stringify(res.body)).not.toContain('Brand new and empty');
  });

  it('still shows a category that has a visible dish, with its price in pence', async () => {
    const res = await request(app.getHttpServer())
      .get('/restaurants/sample-kitchen')
      .expect(200);

    expect(res.body.categories[0].items[0]).toMatchObject({
      name: 'Jollof rice',
      priceInPence: 850,
    });
  });
});