import { INestApplication, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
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
  newCoverPublicId,
  signParams,
} from './../src/images/cloudinary-signature.js';
import {
  IMAGE_CHANGED_MESSAGE,
  IMAGE_NOT_APPROVED_MESSAGE,
  IMAGE_NO_RESTAURANT_MESSAGE,
  IMAGE_TOO_LARGE_MESSAGE,
  IMAGE_WRONG_FORMAT_MESSAGE,
  INVALID_UPLOAD_MESSAGE,
  NO_IMAGE_MESSAGE,
  UPLOAD_NOT_FOUND_MESSAGE,
} from './../src/images/cover-image.service.js';
import { MAX_IMAGE_BYTES, UPLOAD_PRESET_NAME } from './../src/images/image-rules.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// These tests never touch a real database or the real Cloudinary. PrismaService is replaced by an
// in-memory store that supports rolling a transaction back, and CloudinaryClient by a mock.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const REST_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REST_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REST_STATE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const SETTINGS = {
  cloudName: 'testcloud',
  apiKey: '123456789012345',
  apiSecret: 'test-secret-value-1234567890',
};

const goodImage = { format: 'png', bytes: 1234, width: 800, height: 600 };

let restaurants: Row[] = [];
let audits: Row[] = [];
let failNextAudit = false;
let settingsFail = false;
let beforeUpdateMany: (() => void) | null = null;
// Changes made "by someone else" at the same moment. Rolling back OUR transaction must not undo them.
let externalChanges: Array<() => void> = [];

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
  'token-state': 'user-state',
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
  restaurant: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = restaurants.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (beforeUpdateMany) {
        const hook = beforeUpdateMany;
        beforeUpdateMany = null;
        hook();
        externalChanges.push(hook);
      }
      const matching = restaurants.filter((row) => matchesWhere(row, where));
      for (const row of matching) Object.assign(row, data);
      return { count: matching.length };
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
  // Like the real thing: if the work fails, everything it changed is undone,
  // but changes other people already committed stay.
  $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
    const restaurantsBefore = restaurants.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      restaurants = restaurantsBefore;
      audits = auditsBefore;
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

const coverId = (restaurantId: string, random = 'abcdef012345') =>
  newCoverPublicId(restaurantId, random);

describe('Restaurant cover image (e2e, database and Cloudinary mocked)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/restaurant/image';

  beforeEach(async () => {
    restaurants = [
      { id: REST_A, ownerId: 'user-a', status: 'APPROVED', imageUrl: null },
      { id: REST_B, ownerId: 'user-b', status: 'APPROVED', imageUrl: null },
      { id: REST_STATE, ownerId: 'user-state', status: 'APPROVED', imageUrl: null },
    ];
    audits = [];
    failNextAudit = false;
    settingsFail = false;
    beforeUpdateMany = null;
    externalChanges = [];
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
    await server().post(`${BASE}/signature`).expect(401);
    await server().post(BASE).send({ publicId: coverId(REST_A) }).expect(401);
    await server().delete(BASE).expect(401);

    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('says there is no restaurant when the user has none', async () => {
    const res = await as(server().post(`${BASE}/signature`), 'token-none').expect(404);
    expect(res.body.message).toBe(IMAGE_NO_RESTAURANT_MESSAGE);

    await confirm(coverId(REST_A), 'token-none').expect(404);
    await as(server().delete(BASE), 'token-none').expect(404);
  });

  it('refuses everything unless the restaurant is approved', async () => {
    for (const status of ['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED']) {
      restaurants.find((row) => row.id === REST_STATE)!.status = status;

      const sign = await as(server().post(`${BASE}/signature`), 'token-state').expect(409);
      expect(sign.body.message).toBe(IMAGE_NOT_APPROVED_MESSAGE);
      await confirm(coverId(REST_STATE), 'token-state').expect(409);
      await as(server().delete(BASE), 'token-state').expect(409);
    }

    expect(getImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it("signs an upload for the owner's own restaurant, with a signature that covers the file name", async () => {
    const res = await as(server().post(`${BASE}/signature`)).expect(200);

    const upload = res.body.upload;
    expect(upload.publicId).toMatch(new RegExp(`^restaurants/${REST_A}/cover-[0-9a-f]{12}$`));
    expect(upload.uploadPreset).toBe(UPLOAD_PRESET_NAME);
    expect(upload.url).toBe('https://api.cloudinary.com/v1_1/testcloud/image/upload');
    expect(upload.apiKey).toBe(SETTINGS.apiKey);
    expect(upload.maxBytes).toBe(MAX_IMAGE_BYTES);
    expect(upload.allowedFormats).toEqual(['jpg', 'png', 'webp']);
    expect(Math.abs(upload.timestamp - Date.now() / 1000)).toBeLessThan(10);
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

  it('gives each owner names inside their own restaurant folder, and a new name every time', async () => {
    const first = await as(server().post(`${BASE}/signature`)).expect(200);
    const second = await as(server().post(`${BASE}/signature`)).expect(200);
    const other = await as(server().post(`${BASE}/signature`), 'token-b').expect(200);

    expect(first.body.upload.publicId).not.toBe(second.body.upload.publicId);
    expect(other.body.upload.publicId).toMatch(
      new RegExp(`^restaurants/${REST_B}/cover-`),
    );
    expect(other.body.upload.publicId).not.toContain(REST_A);
  });

  it('confirms an upload: saves an address we built, logs it, and deletes nothing', async () => {
    const publicId = coverId(REST_A);

    const res = await confirm(publicId).expect(200);

    expect(res.body).toEqual({ imageUrl: buildImageUrl('testcloud', publicId) });
    expect(getImage).toHaveBeenCalledWith(publicId);
    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', publicId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.image_updated',
      targetType: 'restaurant',
      targetId: REST_A,
      metadata: { format: 'png', bytes: 1234 },
    });
    expect(JSON.stringify(audits[0])).not.toContain('res.cloudinary.com');
  });

  it('replaces an old image: saves the new one first, then deletes only the old one', async () => {
    const oldId = coverId(REST_A, '111111111111');
    const newId = coverId(REST_A, '222222222222');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);

    await confirm(newId).expect(200);

    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', newId));
    expect(deleteImage).toHaveBeenCalledTimes(1);
    expect(deleteImage).toHaveBeenCalledWith(oldId);
  });

  it("refuses a name that is not this restaurant's cover, and asks Cloudinary nothing", async () => {
    const bad = [
      coverId(REST_B),
      `restaurants/${REST_A}/cover-abc`,
      `../restaurants/${REST_A}/cover-abcdef012345`,
      `restaurants/${REST_A}/cover-abcdef012345.jpg`,
      `restaurants/${REST_A}/other/cover-abcdef012345`,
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
    expect(restaurants[0].imageUrl).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('rejects extra or missing fields, such as a web address sent by the browser', async () => {
    const publicId = coverId(REST_A);

    await as(server().post(BASE))
      .send({ publicId, imageUrl: 'http://evil.example/x.png' })
      .expect(400);
    await as(server().post(BASE)).send({ publicId, bytes: 1 }).expect(400);
    await as(server().post(BASE)).send({}).expect(400);
    await as(server().post(BASE)).send({ publicId: 123 }).expect(400);

    expect(getImage).not.toHaveBeenCalled();
    expect(restaurants[0].imageUrl).toBeNull();
  });

  it('refuses when nothing was actually uploaded at that name', async () => {
    getImage.mockResolvedValue(null);

    const res = await confirm(coverId(REST_A)).expect(400);

    expect(res.body.message).toBe(UPLOAD_NOT_FOUND_MESSAGE);
    expect(restaurants[0].imageUrl).toBeNull();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('refuses an image over 5 MB, deletes the uploaded file and changes nothing', async () => {
    const publicId = coverId(REST_A);
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES + 1 });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_TOO_LARGE_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(restaurants[0].imageUrl).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('accepts an image of exactly 5 MB', async () => {
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES });

    await confirm(coverId(REST_A)).expect(200);

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('refuses a format we do not allow, deletes the uploaded file and changes nothing', async () => {
    const publicId = coverId(REST_A);
    getImage.mockResolvedValue({ ...goodImage, format: 'gif' });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_WRONG_FORMAT_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(restaurants[0].imageUrl).toBeNull();
  });

  it('does nothing when the image being confirmed is already the current one', async () => {
    const publicId = coverId(REST_A);
    restaurants[0].imageUrl = buildImageUrl('testcloud', publicId);

    const res = await confirm(publicId).expect(200);

    expect(res.body.imageUrl).toBe(buildImageUrl('testcloud', publicId));
    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('rolls the change back if the audit record cannot be written, and deletes nothing', async () => {
    const oldId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);
    failNextAudit = true;

    const res = await confirm(coverId(REST_A, '222222222222')).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('does not overwrite a change made at the same moment, and keeps the old image', async () => {
    const oldId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);
    beforeUpdateMany = () => {
      restaurants[0].status = 'SUSPENDED';
    };

    const res = await confirm(coverId(REST_A, '222222222222')).expect(409);

    expect(res.body.message).toBe(IMAGE_CHANGED_MESSAGE);
    expect(restaurants[0].status).toBe('SUSPENDED');
    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('still succeeds if deleting the old image from Cloudinary fails', async () => {
    const oldId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);
    deleteImage.mockRejectedValue(new Error('boom'));

    await confirm(coverId(REST_A, '222222222222')).expect(200);

    expect(restaurants[0].imageUrl).toBe(
      buildImageUrl('testcloud', coverId(REST_A, '222222222222')),
    );
  });

  it('never passes on what Cloudinary says when it fails', async () => {
    getImage.mockRejectedValue(new Error('secret internal detail from Cloudinary'));

    const res = await confirm(coverId(REST_A)).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('answers 503 when Cloudinary is not set up', async () => {
    settingsFail = true;

    const sign = await as(server().post(`${BASE}/signature`)).expect(503);
    expect(sign.body.message).toBe(IMAGES_UNAVAILABLE_MESSAGE);
    await confirm(coverId(REST_A)).expect(503);
  });

  it('removes the image, logs it and deletes the file', async () => {
    const oldId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);

    const res = await as(server().delete(BASE)).expect(200);

    expect(res.body).toEqual({ imageUrl: null });
    expect(restaurants[0].imageUrl).toBeNull();
    expect(deleteImage).toHaveBeenCalledWith(oldId);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'restaurant.image_removed',
      targetId: REST_A,
    });
  });

  it('says so when there is no image to remove', async () => {
    const res = await as(server().delete(BASE)).expect(404);

    expect(res.body.message).toBe(NO_IMAGE_MESSAGE);
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('rolls the removal back if the audit record cannot be written, and deletes nothing', async () => {
    const oldId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', oldId);
    failNextAudit = true;

    await as(server().delete(BASE)).expect(500);

    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("keeps one owner's image away from another owner", async () => {
    const aId = coverId(REST_A, '111111111111');
    restaurants[0].imageUrl = buildImageUrl('testcloud', aId);

    // B has no image, so B cannot remove anything, and certainly not A's.
    await as(server().delete(BASE), 'token-b').expect(404);
    // B cannot claim a file named for A's restaurant.
    await confirm(coverId(REST_A, '333333333333'), 'token-b').expect(400);

    expect(restaurants[0].imageUrl).toBe(buildImageUrl('testcloud', aId));
    expect(restaurants[1].imageUrl).toBeNull();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(getImage).not.toHaveBeenCalled();
  });

  it('limits signatures to 20 an hour from one address', async () => {
    for (let i = 0; i < 20; i++) {
      await as(server().post(`${BASE}/signature`)).expect(200);
    }

    await as(server().post(`${BASE}/signature`)).expect(429);
  });
});