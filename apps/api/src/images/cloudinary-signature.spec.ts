import { createHash } from 'node:crypto';
import {
  buildImageUrl,
  isChefPhotoPublicIdFor,
  isChefPortfolioPublicIdFor,
  isCoverPublicIdFor,
  newChefPhotoPublicId,
  newChefPortfolioPublicId,
  newCoverPublicId,
  publicIdFromChefPhotoUrl,
  publicIdFromChefPortfolioUrl,
  publicIdFromImageUrl,
  signParams,
  stringToSign,
} from './cloudinary-signature.js';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const RANDOM = 'abcdef012345';

describe('stringToSign', () => {
  it('sorts the parameters by name and joins them as name=value', () => {
    expect(
      stringToSign({ timestamp: 1315060510, public_id: 'sample_image' }),
    ).toBe('public_id=sample_image&timestamp=1315060510');
  });

  it('leaves out file, cloud_name, resource_type and api_key', () => {
    expect(
      stringToSign({
        timestamp: 1,
        file: 'x',
        cloud_name: 'c',
        resource_type: 'image',
        api_key: '123',
      }),
    ).toBe('timestamp=1');
  });

  it('leaves out empty, null and undefined values', () => {
    expect(
      stringToSign({ timestamp: 1, tags: '', folder: null, eager: undefined }),
    ).toBe('timestamp=1');
  });

  it('joins lists with commas and drops an empty list', () => {
    expect(
      stringToSign({ allowed_formats: ['jpg', 'png'], timestamp: 1 }),
    ).toBe('allowed_formats=jpg,png&timestamp=1');
    expect(stringToSign({ allowed_formats: [], timestamp: 1 })).toBe(
      'timestamp=1',
    );
  });
});

describe('signParams', () => {
  it("matches the SHA-1 example in Cloudinary's own documentation", () => {
    expect(signParams({ timestamp: 1315060510 }, 'abcd', 'sha1')).toBe(
      'a21ad0f63beb4de2e5575204b79ab90bffb02c10',
    );
  });

  it('uses SHA-256 by default', () => {
    const expected = createHash('sha256')
      .update('timestamp=1315060510abcd')
      .digest('hex');

    expect(signParams({ timestamp: 1315060510 }, 'abcd')).toBe(expected);
  });

  it('gives a 40 character signature for SHA-1 and a 64 character one for SHA-256', () => {
    expect(signParams({ timestamp: 1 }, 'abcd', 'sha1')).toHaveLength(40);
    expect(signParams({ timestamp: 1 }, 'abcd', 'sha256')).toHaveLength(64);
  });

  it('gives a different signature when any signed value or the secret changes', () => {
    const base = signParams({ public_id: 'a', timestamp: 1 }, 'secret');

    expect(signParams({ public_id: 'b', timestamp: 1 }, 'secret')).not.toBe(base);
    expect(signParams({ public_id: 'a', timestamp: 2 }, 'secret')).not.toBe(base);
    expect(signParams({ public_id: 'a', timestamp: 1 }, 'other')).not.toBe(base);
  });
});

describe('cover image names', () => {
  it('builds the name from the restaurant id and a random part', () => {
    expect(newCoverPublicId(ID, RANDOM)).toBe(`restaurants/${ID}/cover-${RANDOM}`);
  });

  it('makes a different random part each time', () => {
    const first = newCoverPublicId(ID);
    const second = newCoverPublicId(ID);

    expect(first).not.toBe(second);
    expect(first).toMatch(new RegExp(`^restaurants/${ID}/cover-[0-9a-f]{12}$`));
  });

  it.each(['../etc', 'not-a-uuid', ''])(
    'refuses a restaurant id that is not a UUID: "%s"',
    (bad) => {
      expect(() => newCoverPublicId(bad, RANDOM)).toThrow();
    },
  );

  it('refuses a random part that is not 12 lowercase hex characters', () => {
    expect(() => newCoverPublicId(ID, 'short')).toThrow();
  });

  it('accepts a name that belongs to the restaurant', () => {
    expect(isCoverPublicIdFor(ID, newCoverPublicId(ID, RANDOM))).toBe(true);
  });

  it("refuses another restaurant's image name", () => {
    expect(isCoverPublicIdFor(ID, newCoverPublicId(OTHER_ID, RANDOM))).toBe(false);
  });

  it.each([
    `restaurants/${ID}/cover-abc`,
    `restaurants/${ID}/cover-${RANDOM}.jpg`,
    `restaurants/${ID}/x/cover-${RANDOM}`,
    `restaurants/${ID}/cover-ABCDEF012345`,
    `../restaurants/${ID}/cover-${RANDOM}`,
  ])('refuses a name with the wrong shape: %s', (bad) => {
    expect(isCoverPublicIdFor(ID, bad)).toBe(false);
  });
});

describe('buildImageUrl', () => {
  it('builds the address from our cloud name and the file name', () => {
    expect(buildImageUrl('salekfeg', `restaurants/${ID}/cover-${RANDOM}`)).toBe(
      `https://res.cloudinary.com/salekfeg/image/upload/f_auto,q_auto/restaurants/${ID}/cover-${RANDOM}`,
    );
  });
});


describe('publicIdFromImageUrl', () => {
  const url = buildImageUrl('salekfeg', `restaurants/${ID}/cover-${RANDOM}`);

  it('gives back the file name for an address we built for this restaurant', () => {
    expect(publicIdFromImageUrl('salekfeg', ID, url)).toBe(
      `restaurants/${ID}/cover-${RANDOM}`,
    );
  });

  it('gives null when the address is for a different cloud', () => {
    expect(publicIdFromImageUrl('other-cloud', ID, url)).toBeNull();
  });

  it("gives null for another restaurant's image", () => {
    expect(publicIdFromImageUrl('salekfeg', OTHER_ID, url)).toBeNull();
  });

  it.each([
    'https://example.com/x.png',
    `https://res.cloudinary.com/salekfeg/image/upload/f_auto,q_auto/restaurants/${ID}/cover-${RANDOM}?x=1`,
    '',
    'not a url',
  ])('gives null for something we did not build: "%s"', (bad) => {
    expect(publicIdFromImageUrl('salekfeg', ID, bad)).toBeNull();
  });
});


describe('chef photo names', () => {
  it('builds the name from the chef id and a random part', () => {
    expect(newChefPhotoPublicId(ID, RANDOM)).toBe(`chefs/${ID}/photo-${RANDOM}`);
  });

  it('makes a different random part each time', () => {
    const first = newChefPhotoPublicId(ID);
    const second = newChefPhotoPublicId(ID);

    expect(first).not.toBe(second);
    expect(first).toMatch(new RegExp(`^chefs/${ID}/photo-[0-9a-f]{12}$`));
  });

  it.each(['../etc', 'not-a-uuid', ''])(
    'refuses a chef id that is not a UUID: "%s"',
    (bad) => {
      expect(() => newChefPhotoPublicId(bad, RANDOM)).toThrow();
    },
  );

  it('refuses a random part that is not 12 lowercase hex characters', () => {
    expect(() => newChefPhotoPublicId(ID, 'short')).toThrow();
  });

  it('accepts a name that belongs to the chef', () => {
    expect(isChefPhotoPublicIdFor(ID, newChefPhotoPublicId(ID, RANDOM))).toBe(true);
  });

  it("refuses another chef's photo name", () => {
    expect(isChefPhotoPublicIdFor(ID, newChefPhotoPublicId(OTHER_ID, RANDOM))).toBe(false);
  });

  it('refuses a restaurant cover name', () => {
    expect(isChefPhotoPublicIdFor(ID, newCoverPublicId(ID, RANDOM))).toBe(false);
  });

  it.each([
    `chefs/${ID}/photo-abc`,
    `chefs/${ID}/photo-${RANDOM}.jpg`,
    `chefs/${ID}/x/photo-${RANDOM}`,
    `../chefs/${ID}/photo-${RANDOM}`,
  ])('refuses a name with the wrong shape: %s', (bad) => {
    expect(isChefPhotoPublicIdFor(ID, bad)).toBe(false);
  });
});

describe('publicIdFromChefPhotoUrl', () => {
  const url = buildImageUrl('salekfeg', `chefs/${ID}/photo-${RANDOM}`);

  it('gives back the file name for an address we built for this chef', () => {
    expect(publicIdFromChefPhotoUrl('salekfeg', ID, url)).toBe(
      `chefs/${ID}/photo-${RANDOM}`,
    );
  });

  it('gives null when the address is for a different cloud', () => {
    expect(publicIdFromChefPhotoUrl('other-cloud', ID, url)).toBeNull();
  });

  it("gives null for another chef's photo", () => {
    expect(publicIdFromChefPhotoUrl('salekfeg', OTHER_ID, url)).toBeNull();
  });

  it.each([
    'https://example.com/x.png',
    `${url}?x=1`,
    '',
    'not a url',
  ])('gives null for something we did not build: "%s"', (bad) => {
    expect(publicIdFromChefPhotoUrl('salekfeg', ID, bad)).toBeNull();
  });
});


describe('chef portfolio names', () => {
  it('builds the name from the chef id and a random part', () => {
    expect(newChefPortfolioPublicId(ID, RANDOM)).toBe(
      `chefs/${ID}/portfolio-${RANDOM}`,
    );
  });

  it('makes a different random part each time', () => {
    const first = newChefPortfolioPublicId(ID);
    const second = newChefPortfolioPublicId(ID);

    expect(first).not.toBe(second);
    expect(first).toMatch(new RegExp(`^chefs/${ID}/portfolio-[0-9a-f]{12}$`));
  });

  it.each(['../etc', 'not-a-uuid', ''])(
    'refuses a chef id that is not a UUID: "%s"',
    (bad) => {
      expect(() => newChefPortfolioPublicId(bad, RANDOM)).toThrow();
    },
  );

  it('refuses a random part that is not 12 lowercase hex characters', () => {
    expect(() => newChefPortfolioPublicId(ID, 'short')).toThrow();
  });

  it('accepts a name that belongs to the chef', () => {
    expect(
      isChefPortfolioPublicIdFor(ID, newChefPortfolioPublicId(ID, RANDOM)),
    ).toBe(true);
  });

  it("refuses another chef's gallery name", () => {
    expect(
      isChefPortfolioPublicIdFor(ID, newChefPortfolioPublicId(OTHER_ID, RANDOM)),
    ).toBe(false);
  });

  it('refuses a profile photo name', () => {
    expect(
      isChefPortfolioPublicIdFor(ID, newChefPhotoPublicId(ID, RANDOM)),
    ).toBe(false);
  });

  it('refuses a restaurant cover name', () => {
    expect(isChefPortfolioPublicIdFor(ID, newCoverPublicId(ID, RANDOM))).toBe(
      false,
    );
  });

  it.each([
    `chefs/${ID}/portfolio-abc`,
    `chefs/${ID}/portfolio-${RANDOM}.jpg`,
    `chefs/${ID}/x/portfolio-${RANDOM}`,
    `../chefs/${ID}/portfolio-${RANDOM}`,
  ])('refuses a name with the wrong shape: %s', (bad) => {
    expect(isChefPortfolioPublicIdFor(ID, bad)).toBe(false);
  });
});

describe('publicIdFromChefPortfolioUrl', () => {
  const url = buildImageUrl('salekfeg', `chefs/${ID}/portfolio-${RANDOM}`);

  it('gives back the file name for an address we built for this chef', () => {
    expect(publicIdFromChefPortfolioUrl('salekfeg', ID, url)).toBe(
      `chefs/${ID}/portfolio-${RANDOM}`,
    );
  });

  it('gives null when the address is for a different cloud', () => {
    expect(publicIdFromChefPortfolioUrl('other-cloud', ID, url)).toBeNull();
  });

  it("gives null for another chef's gallery photo", () => {
    expect(publicIdFromChefPortfolioUrl('salekfeg', OTHER_ID, url)).toBeNull();
  });

  it('gives null for the same chef\'s profile photo address', () => {
    const photo = buildImageUrl('salekfeg', `chefs/${ID}/photo-${RANDOM}`);

    expect(publicIdFromChefPortfolioUrl('salekfeg', ID, photo)).toBeNull();
  });

  it.each([
    'https://example.com/x.png',
    `${url}?x=1`,
    '',
    'not a url',
  ])('gives null for something we did not build: "%s"', (bad) => {
    expect(publicIdFromChefPortfolioUrl('salekfeg', ID, bad)).toBeNull();
  });
});