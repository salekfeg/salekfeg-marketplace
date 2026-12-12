import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// The public restaurant page. The database is replaced by a canned answer, so we can check what the
// API turns it into, and what it asks the database for.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FindFirstArgs = { where: Record<string, any>; select: Record<string, any> };

const calls: FindFirstArgs[] = [];

const dish = (overrides: Record<string, unknown>) => ({
  id: 'd1',
  name: 'Dish',
  description: null,
  priceInPence: 850,
  availability: 'AVAILABLE',
  imageUrl: null,
  allergens: [],
  allergensConfirmedAt: null,
  ...overrides,
});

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
      name: 'Mains',
      items: [
        dish({ id: 'd1', name: 'Jollof rice' }),
        dish({ id: 'd2', name: 'Plain rice', allergensConfirmedAt: new Date('2026-12-01T10:00:00Z') }),
        dish({ id: 'd3', name: 'Satay', allergens: ['PEANUTS', 'MILK'] }),
      ],
    },
  ],
};

describe('Public restaurant page: allergens (e2e, database mocked)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    calls.length = 0;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        restaurant: {
          findFirst: async (args: FindFirstArgs) => {
            calls.push(args);
            return restaurant;
          },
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

  const getItems = async () => {
    const res = await request(app.getHttpServer()).get('/restaurants/sample-kitchen').expect(200);
    return res.body.categories[0].items as Array<Record<string, unknown>>;
  };

  it('says "unconfirmed" for a dish nobody has confirmed, which is not the same as "none"', async () => {
    const items = await getItems();

    expect(items.find((item) => item.name === 'Jollof rice')?.allergenStatus).toEqual({
      state: 'UNCONFIRMED',
    });
  });

  it('says "none" only when the restaurant confirmed that the dish has none of the 14', async () => {
    const items = await getItems();

    expect(items.find((item) => item.name === 'Plain rice')?.allergenStatus).toEqual({
      state: 'NONE',
    });
  });

  it('lists the allergens a dish contains, with labels, in the order of the official list', async () => {
    const items = await getItems();

    expect(items.find((item) => item.name === 'Satay')?.allergenStatus).toEqual({
      state: 'CONTAINS',
      codes: ['MILK', 'PEANUTS'],
      labels: ['Milk', 'Peanuts'],
    });
  });

  it('never sends the raw allergen columns', async () => {
    const res = await request(app.getHttpServer()).get('/restaurants/sample-kitchen').expect(200);

    for (const item of res.body.categories[0].items) {
      expect(item).not.toHaveProperty('allergens');
      expect(item).not.toHaveProperty('allergensConfirmedAt');
    }
    expect(JSON.stringify(res.body)).not.toContain('allergensConfirmedAt');
  });

  it('keeps the price and the rest of each dish', async () => {
    const items = await getItems();

    expect(items[0]).toMatchObject({ id: 'd1', name: 'Jollof rice', priceInPence: 850 });
  });

  it('asks the database for the allergen columns of each dish', async () => {
    await getItems();

    const dishColumns = calls[0].select.categories.select.items.select;
    expect(dishColumns).toMatchObject({ allergens: true, allergensConfirmedAt: true });
  });
});
