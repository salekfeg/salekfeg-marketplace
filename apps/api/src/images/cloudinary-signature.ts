import { createHash, randomBytes } from 'node:crypto';

export type SignatureAlgorithm = 'sha1' | 'sha256';

export type SignableValue =
  | string
  | number
  | boolean
  | readonly string[]
  | null
  | undefined;

// These are sent with an upload, but are never part of what gets signed.
const NEVER_SIGNED = new Set(['file', 'cloud_name', 'resource_type', 'api_key']);

// Builds the text Cloudinary signs: the parameters sorted by name, each written as name=value,
// joined with &. Empty values are left out, and lists are joined with commas.
export function stringToSign(params: Record<string, SignableValue>): string {
  return Object.keys(params)
    .filter((key) => !NEVER_SIGNED.has(key))
    .sort()
    .flatMap((key) => {
      const value = params[key];
      if (value === undefined || value === null || value === '') return [];
      if (typeof value === 'object') {
        return value.length === 0 ? [] : [`${key}=${value.join(',')}`];
      }
      return [`${key}=${String(value)}`];
    })
    .join('&');
}

// The signature is the hash of that text with the API secret added on the end.
// The secret is never sent to Cloudinary or to the browser. Only the signature is.
export function signParams(
  params: Record<string, SignableValue>,
  apiSecret: string,
  algorithm: SignatureAlgorithm = 'sha256',
): string {
  return createHash(algorithm)
    .update(stringToSign(params) + apiSecret)
    .digest('hex');
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANDOM_PATTERN = /^[0-9a-f]{12}$/;

// The file name for a restaurant's cover image. We choose it, never the browser.
// A fresh random part for every upload means an old image is never overwritten in place.
export function newCoverPublicId(
  restaurantId: string,
  random: string = randomBytes(6).toString('hex'),
): string {
  if (!UUID_PATTERN.test(restaurantId)) {
    throw new Error('A restaurant id must be a UUID.');
  }
  if (!RANDOM_PATTERN.test(random)) {
    throw new Error('The random part must be 12 lowercase hex characters.');
  }
  return `restaurants/${restaurantId.toLowerCase()}/cover-${random}`;
}

// True only for a cover image name that belongs to THIS restaurant and has exactly our shape.
export function isCoverPublicIdFor(
  restaurantId: string,
  publicId: string,
): boolean {
  if (!UUID_PATTERN.test(restaurantId)) return false;
  // The id was just checked, so it holds only hex digits and hyphens. It is safe inside a pattern.
  const pattern = new RegExp(
    `^restaurants/${restaurantId.toLowerCase()}/cover-[0-9a-f]{12}$`,
  );
  return pattern.test(publicId);
}

// The public address of an image, built only from our own cloud name and a file name we chose.
// f_auto and q_auto let Cloudinary pick the best format and quality for each visitor.
export function buildImageUrl(cloudName: string, publicId: string): string {
  return `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/${publicId}`;
}

// The reverse of buildImageUrl: given an address we built for this restaurant, returns the file name.
// Returns null for anything else, so we only ever delete files that really are this restaurant's covers.
export function publicIdFromImageUrl(
  cloudName: string,
  restaurantId: string,
  url: string,
): string | null {
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/`;
  if (!url.startsWith(prefix)) return null;

  const publicId = url.slice(prefix.length);
  return isCoverPublicIdFor(restaurantId, publicId) ? publicId : null;
}


// The file name for a chef's profile photo. We choose it, never the browser.
export function newChefPhotoPublicId(
  chefId: string,
  random: string = randomBytes(6).toString('hex'),
): string {
  if (!UUID_PATTERN.test(chefId)) {
    throw new Error('A chef profile id must be a UUID.');
  }
  if (!RANDOM_PATTERN.test(random)) {
    throw new Error('The random part must be 12 lowercase hex characters.');
  }
  return `chefs/${chefId.toLowerCase()}/photo-${random}`;
}

// True only for a photo name that belongs to THIS chef profile and has exactly our shape.
export function isChefPhotoPublicIdFor(
  chefId: string,
  publicId: string,
): boolean {
  if (!UUID_PATTERN.test(chefId)) return false;
  // The id was just checked, so it holds only hex digits and hyphens. It is safe inside a pattern.
  const pattern = new RegExp(
    `^chefs/${chefId.toLowerCase()}/photo-[0-9a-f]{12}$`,
  );
  return pattern.test(publicId);
}

// Given an address we built for this chef, returns the file name. Returns null for anything else,
// so we only ever delete files that really are this chef's photos.
export function publicIdFromChefPhotoUrl(
  cloudName: string,
  chefId: string,
  url: string,
): string | null {
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/`;
  if (!url.startsWith(prefix)) return null;

  const publicId = url.slice(prefix.length);
  return isChefPhotoPublicIdFor(chefId, publicId) ? publicId : null;
}

// The file name for a photo in a chef's portfolio gallery. We choose it, never the browser.
export function newChefPortfolioPublicId(
  chefId: string,
  random: string = randomBytes(6).toString('hex'),
): string {
  if (!UUID_PATTERN.test(chefId)) {
    throw new Error('A chef profile id must be a UUID.');
  }
  if (!RANDOM_PATTERN.test(random)) {
    throw new Error('The random part must be 12 lowercase hex characters.');
  }
  return `chefs/${chefId.toLowerCase()}/portfolio-${random}`;
}

// True only for a gallery name that belongs to THIS chef profile and has exactly our shape.
// Profile photo names and restaurant cover names have different shapes, so they never match.
export function isChefPortfolioPublicIdFor(
  chefId: string,
  publicId: string,
): boolean {
  if (!UUID_PATTERN.test(chefId)) return false;
  // The id was just checked, so it holds only hex digits and hyphens. It is safe inside a pattern.
  const pattern = new RegExp(
    `^chefs/${chefId.toLowerCase()}/portfolio-[0-9a-f]{12}$`,
  );
  return pattern.test(publicId);
}

// Given an address we built for this chef's gallery, returns the file name. Returns null for
// anything else, so we only ever delete files that really are this chef's gallery photos.
export function publicIdFromChefPortfolioUrl(
  cloudName: string,
  chefId: string,
  url: string,
): string | null {
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/`;
  if (!url.startsWith(prefix)) return null;

  const publicId = url.slice(prefix.length);
  return isChefPortfolioPublicIdFor(chefId, publicId) ? publicId : null;
}