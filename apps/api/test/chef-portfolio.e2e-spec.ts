import { INestApplication, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { hashToken } from './../src/auth/sessions.service.js';
import {
  CloudinaryClient,
  IMAGES_UNAVAILABLE_MESSAGE,
} from './../src/images/cloudinary.client.js';
import {
  buildImageUrl,
  newChefPhotoPublicId,
  newChefPortfolioPublicId,
  signParams,
} from './../src/images/cloudinary-signature.js';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  IMAGE_WRONG_FORMAT_MESSAGE,
  INVALID_UPLOAD_MESSAGE,
  UPLOAD_NOT_FOUND_MESSAGE,
} from './../src/images/cover-image.service.js';
import {
  MAX_IMAGE_BYTES,
  MAX_PORTFOLIO_IMAGES,
  UPLOAD_PRESET_NAME,
} from './../src/images/image-rules.js';
import {
  PORTFOLIO_FULL_MESSAGE,
  PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE,
  PORTFOLIO_NO_CHEF_MESSAGE,
  PORTFOLIO_PENDING_MESSAGE,
  PORTFOLIO_SUSPENDED_MESSAGE,
} from './../src/my-chef/chef-portfolio.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database or the real Cloudinary. PrismaService is replaced by an
// in-memory store that supports rolling a transaction back, and CloudinaryClient by a mock.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const CHEF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHEF_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const SETTINGS = {
  cloudName: 'testcloud',
  apiKey: '123456789012345',
  apiSecret: 'test-secret-value-1234567890',
};

const goodImage = { format: 'png', bytes: 1234, width: 800, height: 600 };

let chefs: Row[] = [];
let images: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let settingsFail = false;

const getImage = vi.fn();
const deleteImage = vi.fn();
const cloudinaryMock = {
  settings: () => {
    if (settingsFail) throw new ServiceUnavailableException(IMAGES_UNAVAILABLE_MESSAGE);
    return SETTINGS;
  },
  getImage,
  deleteImage,
};

const tokenOwner: Record<string, string> = {
  'token-a': 'user-a',
  'token-b': 'user-b',
  'token-none': 'user-none',
};

function sessionUser(id: string): Row {
  return {
    id,
    email: `${id}@example.com`,
    firstName: id,
    lastName: 'Test',
    passwordHash: '$argon2id$never-in-a-response',
    status: 'ACTIVE',
    roles: [{ role: 'CUSTOMER' }],
  };
}

const matchesWhere = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) => row[key] === value);

const pick = (row: Row, select?: Row): Row =>
  select
    ? Object.fromEntries(
        Object.entries(select)
          .filter(([, on]) => on)
          .map(([key]) => [key, row[key]]),
      )
    : { ...row };

const byOrder = (a: Row, b: Row) =>
  (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  String(a.id).localeCompare(String(b.id));

const prismaMock = {
  session: {
    findUnique: async ({ where }: { where: { tokenHash: string } }) => {
      const token = Object.keys(tokenOwner).find(
        (candidate) => hashToken(candidate) === where.tokenHash,
      );
      return token
        ? {
            id: `session-${token}`,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            lastUsedAt: new Date(),
            user: sessionUser(tokenOwner[token]),
          }
        : null;
    },
    update: async () => ({}),
    deleteMany: async () => ({ count: 0 }),
  },
  chefProfile: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = chefs.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
  },
  chefPortfolioImage: {
    findMany: async ({ where, select }: { where: Row; select?: Row }) =>
      images
        .filter((row) => matchesWhere(row, where))
        .sort(byOrder)
        .map((row) => pick(row, select)),
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = images.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    count: async ({ where }: { where: Row }) =>
      images.filter((row) => matchesWhere(row, where)).length,
    create: async ({ data, select }: { data: Row; select?: Row }) => {
      const row: Row = { id: randomUUID(), sortOrder: 0, createdAt: new Date(), ...data };
      images.push(row);
      return pick(row, select);
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const before = images.length;
      images = images.filter((row) => !matchesWhere(row, where));
      return { count: before - images.length };
    },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      if (failNextAudit) {
        failNextAudit = false;
        throw new Error('audit unavailable');
      }
      audits.push(data);
      return data;
    },
  },
  // Like the real thing: if the work fails, everything it changed is undone.
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const imagesBefore = images.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      images = imagesBefore;
      audits = auditsBefore;
      throw error;
    }
  },
};

const portfolioId = (chefId: string, random = 'abcdef012345') =>
  newChefPortfolioPublicId(chefId, random);

// Puts a gallery photo straight into the store.
function addImage(chefProfileId: string, random: string, overrides: Row = {}): Row {
  const row: Row = {
    id: randomUUID(),
    chefProfileId,
    imageUrl: buildImageUrl('testcloud', portfolioId(chefProfileId, random)),
    sortOrder: 0,
    createdAt: new Date(),
    ...overrides,
  };
  images.push(row);
  return row;
}

const randomOf = (index: number) => index.toString(16).padStart(12, '0');

describe('Chef portfolio gallery (e2e, database and Cloudinary mocked)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/chef/portfolio';

  beforeEach(async () => {
    chefs = [
      { id: CHEF_A, userId: 'user-a', status: 'APPROVED' },
      { id: CHEF_B, userId: 'user-b', status: 'APPROVED' },
    ];
    images = [];
    audits = [];
    failNextAudit = false;
    settingsFail = false;
    getImage.mockReset();
    getImage.mockResolvedValue(goodImage);
    deleteImage.mockReset();
    deleteImage.mockResolvedValue(undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    // A fresh app per test means fresh rate-limit counters per test.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(CloudinaryClient)
      .useValue(cloudinaryMock)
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
  const as = (call: request.Test, token = 'token-a') =>
    call.set('Cookie', `salekfeg_session=${token}`);
  const confirm = (publicId: string, token = 'token-a') =>
    as(server().post(BASE), token).send({ publicId });

  it('refuses every endpoint when nobody is logged in', async () => {
    await server().get(BASE).expect(401);
    await server().post(`${BASE}/signature`).expect(401);
    await server().post(BASE).send({ publicId: portfolioId(CHEF_A) }).expect(401);
    await server().delete(`${BASE}/${randomUUID()}`).expect(401);

    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('says there is no profile when the user has none', async () => {
    const list = await as(server().get(BASE), 'token-none').expect(404);
    expect(list.body.message).toBe(PORTFOLIO_NO_CHEF_MESSAGE);
    await as(server().post(`${BASE}/signature`), 'token-none').expect(404);
    await confirm(portfolioId(CHEF_A), 'token-none').expect(404);
    await as(server().delete(`${BASE}/${randomUUID()}`), 'token-none').expect(404);
  });

  it('refuses to change the gallery while the profile is pending review or suspended', async () => {
    addImage(CHEF_A, randomOf(1));
    const cases: Array<[string, string]> = [
      ['PENDING_APPROVAL', PORTFOLIO_PENDING_MESSAGE],
      ['SUSPENDED', PORTFOLIO_SUSPENDED_MESSAGE],
    ];

    for (const [status, message] of cases) {
      chefs[0].status = status;

      const sign = await as(server().post(`${BASE}/signature`)).expect(409);
      expect(sign.body.message).toBe(message);
      await confirm(portfolioId(CHEF_A)).expect(409);
      await as(server().delete(`${BASE}/${images[0].id}`)).expect(409);
    }

    expect(images).toHaveLength(1);
    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it("shows the gallery in every status, in order, with only this chef's photos and no profile id", async () => {
    const second = addImage(CHEF_A, randomOf(2), { createdAt: new Date('2026-01-02T00:00:00Z') });
    const first = addImage(CHEF_A, randomOf(1), { createdAt: new Date('2026-01-01T00:00:00Z') });
    addImage(CHEF_B, randomOf(3));

    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED']) {
      chefs[0].status = status;

      const res = await as(server().get(BASE)).expect(200);

      expect(res.body.images).toEqual([
        { id: first.id, imageUrl: first.imageUrl },
        { id: second.id, imageUrl: second.imageUrl },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('chefProfileId');
    }
  });

  it('lets a chef add photos while a draft, rejected or approved', async () => {
    for (const status of ['DRAFT', 'REJECTED', 'APPROVED']) {
      chefs[0].status = status;

      await as(server().post(`${BASE}/signature`)).expect(200);
    }
  });

  it("signs an upload for the chef's own profile, with a signature that covers the file name", async () => {
    const res = await as(server().post(`${BASE}/signature`)).expect(200);

    const upload = res.body.upload;
    expect(upload.publicId).toMatch(new RegExp(`^chefs/${CHEF_A}/portfolio-[0-9a-f]{12}$`));
    expect(upload.uploadPreset).toBe(UPLOAD_PRESET_NAME);
    expect(upload.url).toBe('https://api.cloudinary.com/v1_1/testcloud/image/upload');
    expect(upload.apiKey).toBe(SETTINGS.apiKey);
    expect(upload.maxBytes).toBe(MAX_IMAGE_BYTES);
    expect(upload.allowedFormats).toEqual(['jpg', 'png', 'webp']);
    expect(upload.signature).toBe(
      signParams(
        {
          public_id: upload.publicId,
          timestamp: upload.timestamp,
          upload_preset: UPLOAD_PRESET_NAME,
        },
        SETTINGS.apiSecret,
      ),
    );
    expect(JSON.stringify(res.body)).not.toContain(SETTINGS.apiSecret);
  });

  it('gives each chef names inside their own folder, and a new name every time', async () => {
    const first = await as(server().post(`${BASE}/signature`)).expect(200);
    const second = await as(server().post(`${BASE}/signature`)).expect(200);
    const other = await as(server().post(`${BASE}/signature`), 'token-b').expect(200);

    expect(first.body.upload.publicId).not.toBe(second.body.upload.publicId);
    expect(other.body.upload.publicId).toMatch(new RegExp(`^chefs/${CHEF_B}/portfolio-`));
    expect(other.body.upload.publicId).not.toContain(CHEF_A);
  });

  it('stops handing out signatures when the gallery is full', async () => {
    for (let i = 1; i < MAX_PORTFOLIO_IMAGES; i++) addImage(CHEF_A, randomOf(i));

    await as(server().post(`${BASE}/signature`)).expect(200);

    addImage(CHEF_A, randomOf(MAX_PORTFOLIO_IMAGES));
    const res = await as(server().post(`${BASE}/signature`)).expect(409);
    expect(res.body.message).toBe(PORTFOLIO_FULL_MESSAGE);
  });

  it('confirms an upload: saves an address we built, logs it, and deletes nothing', async () => {
    const publicId = portfolioId(CHEF_A);

    const res = await confirm(publicId).expect(200);

    expect(res.body).toEqual({
      image: { id: expect.any(String), imageUrl: buildImageUrl('testcloud', publicId) },
    });
    expect(getImage).toHaveBeenCalledWith(publicId);
    expect(images).toHaveLength(1);
    expect(images[0].chefProfileId).toBe(CHEF_A);
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.portfolio_image_added',
      targetType: 'chef_portfolio_image',
      targetId: images[0].id,
      metadata: { format: 'png', bytes: 1234 },
    });
    expect(JSON.stringify(audits[0])).not.toContain('res.cloudinary.com');
  });

  it('does nothing the second time the same upload is confirmed', async () => {
    const publicId = portfolioId(CHEF_A);

    const first = await confirm(publicId).expect(200);
    const second = await confirm(publicId).expect(200);

    expect(second.body.image.id).toBe(first.body.image.id);
    expect(images).toHaveLength(1);
    expect(audits).toHaveLength(1);
    expect(getImage).toHaveBeenCalledTimes(1);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("refuses a name that is not this chef's gallery photo, and asks Cloudinary nothing", async () => {
    const bad = [
      portfolioId(CHEF_B),
      newChefPhotoPublicId(CHEF_A, 'abcdef012345'),
      `restaurants/${CHEF_A}/cover-abcdef012345`,
      `chefs/${CHEF_A}/portfolio-abc`,
      `../chefs/${CHEF_A}/portfolio-abcdef012345`,
      `chefs/${CHEF_A}/portfolio-abcdef012345.jpg`,
      '',
      'x'.repeat(300),
    ];

    for (const publicId of bad) {
      const res = await confirm(publicId).expect(400);
      if (publicId.length <= 200) {
        expect(res.body.message).toBe(INVALID_UPLOAD_MESSAGE);
      }
    }

    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(images).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('rejects extra or missing fields, such as a web address sent by the browser', async () => {
    const publicId = portfolioId(CHEF_A);

    await as(server().post(BASE)).send({ publicId, imageUrl: 'http://evil.example/x.png' }).expect(400);
    await as(server().post(BASE)).send({ publicId, bytes: 1 }).expect(400);
    await as(server().post(BASE)).send({}).expect(400);
    await as(server().post(BASE)).send({ publicId: 123 }).expect(400);

    expect(getImage).not.toHaveBeenCalled();
    expect(images).toHaveLength(0);
  });

  it('refuses when nothing was actually uploaded at that name', async () => {
    getImage.mockResolvedValue(null);

    const res = await confirm(portfolioId(CHEF_A)).expect(400);

    expect(res.body.message).toBe(UPLOAD_NOT_FOUND_MESSAGE);
    expect(images).toHaveLength(0);
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('refuses a photo over 5 MB, deletes the uploaded file and adds nothing', async () => {
    const publicId = portfolioId(CHEF_A);
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES + 1 });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_TOO_LARGE_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(images).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('accepts a photo of exactly 5 MB', async () => {
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES });

    await confirm(portfolioId(CHEF_A)).expect(200);

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('refuses a format we do not allow, deletes the uploaded file and adds nothing', async () => {
    const publicId = portfolioId(CHEF_A);
    getImage.mockResolvedValue({ ...goodImage, format: 'gif' });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_WRONG_FORMAT_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(images).toHaveLength(0);
  });

  it('refuses a ninth photo, deletes the uploaded file and does not ask Cloudinary about it', async () => {
    for (let i = 1; i <= MAX_PORTFOLIO_IMAGES; i++) addImage(CHEF_A, randomOf(i));
    const publicId = portfolioId(CHEF_A, 'fffffffffff0');

    const res = await confirm(publicId).expect(409);

    expect(res.body.message).toBe(PORTFOLIO_FULL_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(getImage).not.toHaveBeenCalled();
    expect(images).toHaveLength(MAX_PORTFOLIO_IMAGES);
    expect(audits).toHaveLength(0);
  });

  it('rolls the addition back if the audit record cannot be written, and deletes nothing', async () => {
    failNextAudit = true;

    const res = await confirm(portfolioId(CHEF_A)).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(images).toHaveLength(0);
    expect(audits).toHaveLength(0);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('never passes on what Cloudinary says when it fails', async () => {
    getImage.mockRejectedValue(new Error('secret internal detail from Cloudinary'));

    const res = await confirm(portfolioId(CHEF_A)).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('answers 503 when Cloudinary is not set up', async () => {
    settingsFail = true;

    const sign = await as(server().post(`${BASE}/signature`)).expect(503);
    expect(sign.body.message).toBe(IMAGES_UNAVAILABLE_MESSAGE);
    await confirm(portfolioId(CHEF_A)).expect(503);
  });

  it('removes a photo, logs it and deletes the file', async () => {
    const publicId = portfolioId(CHEF_A, '111111111111');
    const row = addImage(CHEF_A, '111111111111');

    const res = await as(server().delete(`${BASE}/${row.id}`)).expect(200);

    expect(res.body).toEqual({ message: 'Gallery photo removed' });
    expect(images).toHaveLength(0);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.portfolio_image_removed',
      targetType: 'chef_portfolio_image',
      targetId: row.id,
      metadata: { chefProfileId: CHEF_A },
    });
  });

  it("gives the same 404 for a missing photo and another chef's photo, and 400 for a bad id", async () => {
    const theirs = addImage(CHEF_B, '222222222222');

    const other = await as(server().delete(`${BASE}/${theirs.id}`)).expect(404);
    const missing = await as(server().delete(`${BASE}/${randomUUID()}`)).expect(404);
    await as(server().delete(`${BASE}/not-a-uuid`)).expect(400);

    expect(other.body.message).toBe(PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE);
    expect(missing.body.message).toBe(PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE);
    expect(images).toHaveLength(1);
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('rolls the removal back if the audit record cannot be written, and deletes nothing', async () => {
    const row = addImage(CHEF_A, '111111111111');
    failNextAudit = true;

    await as(server().delete(`${BASE}/${row.id}`)).expect(500);

    expect(images).toHaveLength(1);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('still removes the photo if deleting the file from Cloudinary fails', async () => {
    const row = addImage(CHEF_A, '111111111111');
    deleteImage.mockRejectedValue(new Error('boom'));

    await as(server().delete(`${BASE}/${row.id}`)).expect(200);

    expect(images).toHaveLength(0);
  });

  it('removes the row but touches no file when the stored address is not one we built', async () => {
    const row = addImage(CHEF_A, '111111111111', { imageUrl: 'https://example.com/x.png' });

    await as(server().delete(`${BASE}/${row.id}`)).expect(200);

    expect(images).toHaveLength(0);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('limits signatures to 20 an hour from one address', async () => {
    for (let i = 0; i < 20; i++) {
      await as(server().post(`${BASE}/signature`)).expect(200);
    }

    await as(server().post(`${BASE}/signature`)).expect(429);
  });
});