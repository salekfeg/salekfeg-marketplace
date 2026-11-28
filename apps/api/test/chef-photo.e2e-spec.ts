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
  newChefPhotoPublicId,
  signParams,
} from './../src/images/cloudinary-signature.js';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  IMAGE_WRONG_FORMAT_MESSAGE,
  INVALID_UPLOAD_MESSAGE,
  UPLOAD_NOT_FOUND_MESSAGE,
} from './../src/images/cover-image.service.js';
import { MAX_IMAGE_BYTES, UPLOAD_PRESET_NAME } from './../src/images/image-rules.js';
import {
  NO_PHOTO_MESSAGE,
  PHOTO_CHANGED_MESSAGE,
  PHOTO_NO_CHEF_MESSAGE,
  PHOTO_PENDING_MESSAGE,
  PHOTO_SUSPENDED_MESSAGE,
} from './../src/my-chef/chef-photo.service.js';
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
  chefProfile: {
    findUnique: async ({ where, select }: { where: Row; select?: Row }) => {
      const found = chefs.find((row) => matchesWhere(row, where));
      return found ? pick(found, select) : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (beforeUpdateMany) {
        const hook = beforeUpdateMany;
        beforeUpdateMany = null;
        hook();
        externalChanges.push(hook);
      }
      const matching = chefs.filter((row) => matchesWhere(row, where));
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
    const chefsBefore = chefs.map((row) => ({ ...row }));
    const auditsBefore = [...audits];
    try {
      return await work(prismaMock);
    } catch (error) {
      chefs = chefsBefore;
      audits = auditsBefore;
      for (const change of externalChanges) change();
      throw error;
    }
  },
};

const photoId = (chefId: string, random = 'abcdef012345') =>
  newChefPhotoPublicId(chefId, random);

describe('Chef profile photo (e2e, database and Cloudinary mocked)', () => {
  let app: INestApplication<App>;
  const BASE = '/me/chef/photo';

  beforeEach(async () => {
    chefs = [
      { id: CHEF_A, userId: 'user-a', status: 'APPROVED', photoUrl: null },
      { id: CHEF_B, userId: 'user-b', status: 'APPROVED', photoUrl: null },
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
    await server().post(BASE).send({ publicId: photoId(CHEF_A) }).expect(401);
    await server().delete(BASE).expect(401);

    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('says there is no profile when the user has none', async () => {
    const res = await as(server().post(`${BASE}/signature`), 'token-none').expect(404);
    expect(res.body.message).toBe(PHOTO_NO_CHEF_MESSAGE);

    await confirm(photoId(CHEF_A), 'token-none').expect(404);
    await as(server().delete(BASE), 'token-none').expect(404);
  });

  it('refuses everything while the profile is pending review or suspended', async () => {
    const cases: Array<[string, string]> = [
      ['PENDING_APPROVAL', PHOTO_PENDING_MESSAGE],
      ['SUSPENDED', PHOTO_SUSPENDED_MESSAGE],
    ];

    for (const [status, message] of cases) {
      chefs[0].status = status;

      const sign = await as(server().post(`${BASE}/signature`)).expect(409);
      expect(sign.body.message).toBe(message);
      await confirm(photoId(CHEF_A)).expect(409);
      await as(server().delete(BASE)).expect(409);
    }

    expect(getImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('lets a chef add a photo while a draft, rejected or approved', async () => {
    for (const status of ['DRAFT', 'REJECTED', 'APPROVED']) {
      chefs[0].status = status;

      await as(server().post(`${BASE}/signature`)).expect(200);
    }
  });

  it("signs an upload for the chef's own profile, with a signature that covers the file name", async () => {
    const res = await as(server().post(`${BASE}/signature`)).expect(200);

    const upload = res.body.upload;
    expect(upload.publicId).toMatch(new RegExp(`^chefs/${CHEF_A}/photo-[0-9a-f]{12}$`));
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
    expect(other.body.upload.publicId).toMatch(new RegExp(`^chefs/${CHEF_B}/photo-`));
    expect(other.body.upload.publicId).not.toContain(CHEF_A);
  });

  it('confirms an upload: saves an address we built, logs it, and deletes nothing', async () => {
    const publicId = photoId(CHEF_A);

    const res = await confirm(publicId).expect(200);

    expect(res.body).toEqual({ photoUrl: buildImageUrl('testcloud', publicId) });
    expect(getImage).toHaveBeenCalledWith(publicId);
    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', publicId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.photo_updated',
      targetType: 'chef_profile',
      targetId: CHEF_A,
      metadata: { format: 'png', bytes: 1234 },
    });
    expect(JSON.stringify(audits[0])).not.toContain('res.cloudinary.com');
  });

  it('replaces an old photo: saves the new one first, then deletes only the old one', async () => {
    const oldId = photoId(CHEF_A, '111111111111');
    const newId = photoId(CHEF_A, '222222222222');
    chefs[0].photoUrl = buildImageUrl('testcloud', oldId);

    await confirm(newId).expect(200);

    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', newId));
    expect(deleteImage).toHaveBeenCalledTimes(1);
    expect(deleteImage).toHaveBeenCalledWith(oldId);
  });

  it("refuses a name that is not this chef's photo, and asks Cloudinary nothing", async () => {
    const bad = [
      photoId(CHEF_B),
      `chefs/${CHEF_A}/photo-abc`,
      `../chefs/${CHEF_A}/photo-abcdef012345`,
      `chefs/${CHEF_A}/photo-abcdef012345.jpg`,
      `restaurants/${CHEF_A}/cover-abcdef012345`,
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
    expect(chefs[0].photoUrl).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('rejects extra or missing fields, such as a web address sent by the browser', async () => {
    const publicId = photoId(CHEF_A);

    await as(server().post(BASE))
      .send({ publicId, photoUrl: 'http://evil.example/x.png' })
      .expect(400);
    await as(server().post(BASE)).send({ publicId, bytes: 1 }).expect(400);
    await as(server().post(BASE)).send({}).expect(400);
    await as(server().post(BASE)).send({ publicId: 123 }).expect(400);

    expect(getImage).not.toHaveBeenCalled();
    expect(chefs[0].photoUrl).toBeNull();
  });

  it('refuses when nothing was actually uploaded at that name', async () => {
    getImage.mockResolvedValue(null);

    const res = await confirm(photoId(CHEF_A)).expect(400);

    expect(res.body.message).toBe(UPLOAD_NOT_FOUND_MESSAGE);
    expect(chefs[0].photoUrl).toBeNull();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('refuses a photo over 5 MB, deletes the uploaded file and changes nothing', async () => {
    const publicId = photoId(CHEF_A);
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES + 1 });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_TOO_LARGE_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(chefs[0].photoUrl).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('accepts a photo of exactly 5 MB', async () => {
    getImage.mockResolvedValue({ ...goodImage, bytes: MAX_IMAGE_BYTES });

    await confirm(photoId(CHEF_A)).expect(200);

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it('refuses a format we do not allow, deletes the uploaded file and changes nothing', async () => {
    const publicId = photoId(CHEF_A);
    getImage.mockResolvedValue({ ...goodImage, format: 'gif' });

    const res = await confirm(publicId).expect(400);

    expect(res.body.message).toBe(IMAGE_WRONG_FORMAT_MESSAGE);
    expect(deleteImage).toHaveBeenCalledWith(publicId);
    expect(chefs[0].photoUrl).toBeNull();
  });

  it('does nothing when the photo being confirmed is already the current one', async () => {
    const publicId = photoId(CHEF_A);
    chefs[0].photoUrl = buildImageUrl('testcloud', publicId);

    const res = await confirm(publicId).expect(200);

    expect(res.body.photoUrl).toBe(buildImageUrl('testcloud', publicId));
    expect(getImage).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('rolls the change back if the audit record cannot be written, and deletes nothing', async () => {
    const oldId = photoId(CHEF_A, '111111111111');
    chefs[0].photoUrl = buildImageUrl('testcloud', oldId);
    failNextAudit = true;

    const res = await confirm(photoId(CHEF_A, '222222222222')).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('does not overwrite a change made at the same moment, and keeps the old photo', async () => {
    const oldId = photoId(CHEF_A, '111111111111');
    chefs[0].photoUrl = buildImageUrl('testcloud', oldId);
    beforeUpdateMany = () => {
      chefs[0].status = 'SUSPENDED';
    };

    const res = await confirm(photoId(CHEF_A, '222222222222')).expect(409);

    expect(res.body.message).toBe(PHOTO_CHANGED_MESSAGE);
    expect(chefs[0].status).toBe('SUSPENDED');
    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('still succeeds if deleting the old photo from Cloudinary fails', async () => {
    chefs[0].photoUrl = buildImageUrl('testcloud', photoId(CHEF_A, '111111111111'));
    deleteImage.mockRejectedValue(new Error('boom'));

    await confirm(photoId(CHEF_A, '222222222222')).expect(200);

    expect(chefs[0].photoUrl).toBe(
      buildImageUrl('testcloud', photoId(CHEF_A, '222222222222')),
    );
  });

  it('never passes on what Cloudinary says when it fails', async () => {
    getImage.mockRejectedValue(new Error('secret internal detail from Cloudinary'));

    const res = await confirm(photoId(CHEF_A)).expect(500);

    expect(res.body.message).toBe('Something went wrong. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('answers 503 when Cloudinary is not set up', async () => {
    settingsFail = true;

    const sign = await as(server().post(`${BASE}/signature`)).expect(503);
    expect(sign.body.message).toBe(IMAGES_UNAVAILABLE_MESSAGE);
    await confirm(photoId(CHEF_A)).expect(503);
  });

  it('removes the photo, logs it and deletes the file', async () => {
    const oldId = photoId(CHEF_A, '111111111111');
    chefs[0].photoUrl = buildImageUrl('testcloud', oldId);

    const res = await as(server().delete(BASE)).expect(200);

    expect(res.body).toEqual({ photoUrl: null });
    expect(chefs[0].photoUrl).toBeNull();
    expect(deleteImage).toHaveBeenCalledWith(oldId);
    expect(audits[0]).toMatchObject({
      actorId: 'user-a',
      action: 'chef.photo_removed',
      targetId: CHEF_A,
    });
  });

  it('says so when there is no photo to remove', async () => {
    const res = await as(server().delete(BASE)).expect(404);

    expect(res.body.message).toBe(NO_PHOTO_MESSAGE);
    expect(deleteImage).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
  });

  it('rolls the removal back if the audit record cannot be written, and deletes nothing', async () => {
    const oldId = photoId(CHEF_A, '111111111111');
    chefs[0].photoUrl = buildImageUrl('testcloud', oldId);
    failNextAudit = true;

    await as(server().delete(BASE)).expect(500);

    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', oldId));
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("keeps one chef's photo away from another chef", async () => {
    const aId = photoId(CHEF_A, '111111111111');
    chefs[0].photoUrl = buildImageUrl('testcloud', aId);

    // B has no photo, so B cannot remove anything, and certainly not A's.
    await as(server().delete(BASE), 'token-b').expect(404);
    // B cannot claim a file named for A's profile.
    await confirm(photoId(CHEF_A, '333333333333'), 'token-b').expect(400);

    expect(chefs[0].photoUrl).toBe(buildImageUrl('testcloud', aId));
    expect(chefs[1].photoUrl).toBeNull();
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