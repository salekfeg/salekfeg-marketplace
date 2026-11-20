import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// An in-memory stand-in for the database. It imitates the filters the service uses,
// so these tests prove the rules (approved only, no leaks), not just that the code runs.
type Row = Record<string, unknown>;

const secret = {
  ownerId: 'owner-secret-id',
  email: 'secret-owner@example.com',
  phone: '+441234567890',
  rejectionReason: 'secret rejection reason',
  reviewedAt: new Date(),
  submittedAt: new Date(),
};

const restaurants: Row[] = [
  {
    id: 'r1', name: 'Approved Kitchen', slug: 'approved-kitchen', description: 'Nigerian food',
    cuisines: ['Nigerian'], city: 'Manchester', imageUrl: null, addressLine: '1 High Street', postcode: 'M1 1AA',
    status: 'APPROVED', ...secret,
  },
  {
    id: 'r2', name: 'Jamaican Spot', slug: 'jamaican-spot', description: 'Jerk chicken',
    cuisines: ['Jamaican'], city: 'London', imageUrl: null, addressLine: '2 Low Road', postcode: 'E1 1AA',
    status: 'APPROVED', ...secret,
  },
  { id: 'r3', name: 'Draft Place', slug: 'draft-place', cuisines: ['Nigerian'], city: 'Manchester', status: 'DRAFT', ...secret },
  { id: 'r4', name: 'Pending Place', slug: 'pending-place', cuisines: ['Nigerian'], city: 'Manchester', status: 'PENDING_APPROVAL', ...secret },
  { id: 'r5', name: 'Rejected Place', slug: 'rejected-place', cuisines: ['Nigerian'], city: 'Manchester', status: 'REJECTED', ...secret },
  { id: 'r6', name: 'Suspended Place', slug: 'suspended-place', cuisines: ['Nigerian'], city: 'Manchester', status: 'SUSPENDED', ...secret },
];

const categories: Row[] = [
  { id: 'c1', restaurantId: 'r1', name: 'Rice dishes', sortOrder: 0 },
];

const menuItems: Row[] = [
  { id: 'm1', restaurantId: 'r1', categoryId: 'c1', name: 'Jollof rice', description: 'Smoky', priceInPence: 850, availability: 'AVAILABLE', imageUrl: null, sortOrder: 0 },
  { id: 'm2', restaurantId: 'r1', categoryId: 'c1', name: 'Fried rice', description: null, priceInPence: 900, availability: 'SOLD_OUT', imageUrl: null, sortOrder: 1 },
  { id: 'm3', restaurantId: 'r1', categoryId: 'c1', name: 'Hidden dish', description: null, priceInPence: 100, availability: 'UNAVAILABLE', imageUrl: null, sortOrder: 2 },
];

const chefs: Row[] = [
  {
    id: 'h1', displayName: 'Approved Chef', slug: 'approved-chef', bio: 'Cooks Nigerian food', yearsOfExperience: 8,
    specialities: ['Suya'], cuisines: ['Nigerian'], serviceAreas: ['Manchester'], photoUrl: null,
    status: 'APPROVED', userId: 'chef-user-secret', ...secret,
  },
  {
    id: 'h2', displayName: 'Ghana Chef', slug: 'ghana-chef', bio: null, yearsOfExperience: null,
    specialities: [], cuisines: ['Ghanaian'], serviceAreas: ['London'], photoUrl: null,
    status: 'APPROVED', userId: 'chef-user-secret-2', ...secret,
  },
  { id: 'h3', displayName: 'Draft Chef', slug: 'draft-chef', cuisines: ['Nigerian'], serviceAreas: ['Manchester'], status: 'DRAFT', ...secret },
  { id: 'h4', displayName: 'Pending Chef', slug: 'pending-chef', cuisines: ['Nigerian'], serviceAreas: ['Manchester'], status: 'PENDING_APPROVAL', ...secret },
];

const chefPackages: Row[] = [
  { id: 'p1', chefProfileId: 'h1', name: 'Dinner party', description: 'Up to 10 guests', indicativePriceInPence: 25000, isActive: true, sortOrder: 0 },
  { id: 'p2', chefProfileId: 'h1', name: 'Old package', description: null, indicativePriceInPence: 100, isActive: false, sortOrder: 1 },
];

// Keeps only the columns named in "select", like the database does.
function pick(row: Row, select: Row | undefined, nested: Record<string, (r: Row) => Row[]> = {}): Row {
  if (!select) return row;
  const out: Row = {};
  for (const [key, value] of Object.entries(select)) {
    if (value === true) {
      out[key] = row[key];
    } else if (nested[key]) {
      const sub = value as { where?: Row; orderBy?: unknown; select?: Row };
      out[key] = nested[key](row)
        .filter((child) => matches(child, sub.where))
        .map((child) => pick(child, sub.select, nestedFor(key)));
    }
  }
  return out;
}

function nestedFor(key: string): Record<string, (r: Row) => Row[]> {
  if (key === 'categories') {
    return { items: (category) => menuItems.filter((item) => item.categoryId === category.id) };
  }
  return {};
}

// Imitates the "where" conditions the service uses.
function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];
    if (condition && typeof condition === 'object') {
      const c = condition as Record<string, unknown>;
      if ('equals' in c) {
        return String(value ?? '').toLowerCase() === String(c.equals).toLowerCase();
      }
      if ('has' in c) return Array.isArray(value) && value.includes(c.has);
      if ('in' in c) return (c.in as unknown[]).includes(value);
    }
    return value === condition;
  });
}

function findMany(rows: Row[], args: { where?: Row; select?: Row; skip?: number; take?: number }, nested: Record<string, (r: Row) => Row[]> = {}) {
  const filtered = rows.filter((row) => matches(row, args.where));
  const sorted = [...filtered].sort((a, b) =>
    String(a.name ?? a.displayName).localeCompare(String(b.name ?? b.displayName)),
  );
  const start = args.skip ?? 0;
  const end = args.take ? start + args.take : undefined;
  return sorted.slice(start, end).map((row) => pick(row, args.select, nested));
}

const restaurantNested = { categories: (r: Row) => categories.filter((c) => c.restaurantId === r.id) };
const chefNested = { packages: (r: Row) => chefPackages.filter((p) => p.chefProfileId === r.id) };

const prismaMock = {
  restaurant: {
    findMany: async (args: Parameters<typeof findMany>[1]) => findMany(restaurants, args),
    count: async ({ where }: { where?: Row }) => restaurants.filter((r) => matches(r, where)).length,
    findFirst: async ({ where, select }: { where?: Row; select?: Row }) => {
      const found = restaurants.find((r) => matches(r, where));
      return found ? pick(found, select, restaurantNested) : null;
    },
  },
  chefProfile: {
    findMany: async (args: Parameters<typeof findMany>[1]) => findMany(chefs, args),
    count: async ({ where }: { where?: Row }) => chefs.filter((c) => matches(c, where)).length,
    findFirst: async ({ where, select }: { where?: Row; select?: Row }) => {
      const found = chefs.find((c) => matches(c, where));
      return found ? pick(found, select, chefNested) : null;
    },
  },
};

describe('Public restaurant and chef listings (e2e, in-memory store)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  const server = () => request(app.getHttpServer());

  it('lists only APPROVED restaurants', async () => {
    const res = await server().get('/restaurants').expect(200);

    const slugs = res.body.items.map((r: { slug: string }) => r.slug).sort();
    expect(slugs).toEqual(['approved-kitchen', 'jamaican-spot']);
    expect(res.body.total).toBe(2);
  });

  it('never leaks private restaurant fields', async () => {
    const res = await server().get('/restaurants').expect(200);
    const text = JSON.stringify(res.body);

    for (const secretText of ['owner-secret-id', 'secret-owner@example.com', '+441234567890', 'secret rejection reason', 'reviewedAt', 'submittedAt', 'ownerId']) {
      expect(text).not.toContain(secretText);
    }
  });

  it('filters restaurants by city (any capitalisation) and by cuisine', async () => {
    const byCity = await server().get('/restaurants?city=manchester').expect(200);
    expect(byCity.body.items.map((r: { slug: string }) => r.slug)).toEqual(['approved-kitchen']);

    const byCuisine = await server().get('/restaurants?cuisine=Jamaican').expect(200);
    expect(byCuisine.body.items.map((r: { slug: string }) => r.slug)).toEqual(['jamaican-spot']);
  });

  it('pages the results and reports the total', async () => {
    const res = await server().get('/restaurants?page=2&pageSize=1').expect(200);

    expect(res.body.items).toHaveLength(1);
    expect(res.body.total).toBe(2);
    expect(res.body.page).toBe(2);
    expect(res.body.pageSize).toBe(1);
  });

  it('rejects bad paging and unknown query fields with 400', async () => {
    await server().get('/restaurants?pageSize=500').expect(400);
    await server().get('/restaurants?page=0').expect(400);
    await server().get('/restaurants?page=abc').expect(400);
    await server().get('/restaurants?status=DRAFT').expect(400);
  });

  it('shows an approved restaurant with its menu, hiding UNAVAILABLE dishes', async () => {
    const res = await server().get('/restaurants/approved-kitchen').expect(200);

    expect(res.body.name).toBe('Approved Kitchen');
    expect(res.body.categories).toHaveLength(1);
    const dishes = res.body.categories[0].items.map((i: { name: string }) => i.name);
    expect(dishes).toEqual(['Jollof rice', 'Fried rice']);
    expect(dishes).not.toContain('Hidden dish');
    expect(res.body.categories[0].items[0].priceInPence).toBe(850);
    expect(JSON.stringify(res.body)).not.toContain('secret-owner@example.com');
  });

  it('gives the identical 404 for missing, draft, pending, rejected and suspended restaurants', async () => {
    const slugs = ['does-not-exist', 'draft-place', 'pending-place', 'rejected-place', 'suspended-place'];
    const bodies = [];
    for (const slug of slugs) {
      const res = await server().get(`/restaurants/${slug}`).expect(404);
      bodies.push(res.body.message);
    }
    expect(new Set(bodies)).toEqual(new Set(['Not found']));
  });

  it('lists only APPROVED chefs and never leaks private fields', async () => {
    const res = await server().get('/chefs').expect(200);

    expect(res.body.items.map((c: { slug: string }) => c.slug).sort()).toEqual(['approved-chef', 'ghana-chef']);
    const text = JSON.stringify(res.body);
    for (const secretText of ['chef-user-secret', 'secret-owner@example.com', '+441234567890', 'secret rejection reason', 'userId']) {
      expect(text).not.toContain(secretText);
    }
  });

  it('filters chefs by service area and cuisine', async () => {
    const byArea = await server().get('/chefs?area=London').expect(200);
    expect(byArea.body.items.map((c: { slug: string }) => c.slug)).toEqual(['ghana-chef']);

    const byCuisine = await server().get('/chefs?cuisine=Nigerian').expect(200);
    expect(byCuisine.body.items.map((c: { slug: string }) => c.slug)).toEqual(['approved-chef']);
  });

  it('shows an approved chef with only their active packages', async () => {
    const res = await server().get('/chefs/approved-chef').expect(200);

    expect(res.body.displayName).toBe('Approved Chef');
    expect(res.body.packages.map((p: { name: string }) => p.name)).toEqual(['Dinner party']);
    expect(res.body.packages[0].indicativePriceInPence).toBe(25000);
  });

  it('gives the identical 404 for missing, draft and pending chefs', async () => {
    for (const slug of ['does-not-exist', 'draft-chef', 'pending-chef']) {
      const res = await server().get(`/chefs/${slug}`).expect(404);
      expect(res.body.message).toBe('Not found');
    }
  });
});