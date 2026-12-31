import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { NOT_FOUND_MESSAGE } from './../src/listings/listings.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Records what the public chef page asks the database for, so we can check that only public
// columns are requested. The database itself is replaced by a canned answer.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FindFirstArgs = { where: Record<string, any>; select: Record<string, any> };

const calls: FindFirstArgs[] = [];
let row: Record<string, unknown> | null = null;

const chefRow = {
  id: 'c1',
  displayName: 'Chef Ada',
  slug: 'chef-ada',
  bio: 'I cook Nigerian food.',
  yearsOfExperience: 8,
  specialities: ['Suya'],
  cuisines: ['Nigerian'],
  serviceAreas: ['Manchester'],
  photoUrl: 'https://res.cloudinary.com/salekfeg/image/upload/f_auto,q_auto/chefs/x/photo-abcdef012345',
  availableWeekdays: [5, 6, 7],
  minimumNoticeDays: 3,
    portfolio: [
    {
      id: 'g1',
      imageUrl:
        'https://res.cloudinary.com/salekfeg/image/upload/f_auto,q_auto/chefs/x/portfolio-abcdef012345',
    },
  ],
  packages: [
    {
      id: 'p1',
      name: 'Dinner party',
      description: null,
      indicativePriceInPence: 25000,
    },
  ],
};

describe('Public chef page (e2e, database mocked)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    calls.length = 0;
    row = chefRow;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        chefProfile: {
          findFirst: async (args: FindFirstArgs) => {
            calls.push(args);
            return row;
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

  it('sends the photo, the booking days and the minimum notice', async () => {
    const res = await request(app.getHttpServer()).get('/chefs/chef-ada').expect(200);

    expect(res.body).toMatchObject({
      displayName: 'Chef Ada',
      photoUrl: chefRow.photoUrl,
      availableWeekdays: [5, 6, 7],
      minimumNoticeDays: 3,
    });
    expect(res.body.packages).toHaveLength(1);
    expect(res.body.portfolio).toEqual(chefRow.portfolio);
  });

  it('asks the database for exactly the public columns and nothing private', async () => {
    await request(app.getHttpServer()).get('/chefs/chef-ada').expect(200);

    expect(Object.keys(calls[0].select).sort()).toEqual(
      [
        'id',
        'displayName',
        'slug',
        'bio',
        'yearsOfExperience',
        'specialities',
        'cuisines',
        'serviceAreas',
        'photoUrl',
        'lastSeenAt',
        'availableWeekdays',
        'minimumNoticeDays',
        'packages',
        'portfolio',
      ].sort(),
    );
    for (const secret of [
      'userId',
      'user',
      'status',
      'rejectionReason',
      'submittedAt',
      'reviewedAt',
      'foodSafetyDeclaredAt',
      'blockedDates',
    ]) {
      expect(calls[0].select).not.toHaveProperty(secret);
    }
  });

  it('only asks for approved chefs, and only for visible packages with public columns', async () => {
    await request(app.getHttpServer()).get('/chefs/chef-ada').expect(200);

    expect(calls[0].where).toEqual({ slug: 'chef-ada', status: 'APPROVED' });
    const portfolio = calls[0].select.portfolio;
    expect(Object.keys(portfolio.select).sort()).toEqual(['id', 'imageUrl']);
    expect(portfolio.orderBy).toEqual([
      { sortOrder: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    const packages = calls[0].select.packages;
    expect(packages.where).toEqual({ isActive: true });
    expect(Object.keys(packages.select).sort()).toEqual(
      ['id', 'name', 'description', 'indicativePriceInPence', 'imageUrl'].sort(),
    );
  });

  it('gives the same 404 when the chef is missing, a draft, pending, rejected or suspended', async () => {
    row = null;

    const res = await request(app.getHttpServer()).get('/chefs/chef-ada').expect(404);

    expect(res.body.message).toBe(NOT_FOUND_MESSAGE);
  });
});