import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { CloudinaryClient } from '../images/cloudinary.client.js';
import { readCloudinaryConfig } from '../images/cloudinary-config.js';
import { buildImageUrl } from '../images/cloudinary-signature.js';
import { MAX_IMAGE_BYTES } from '../images/image-rules.js';
import { CancelledError, ask } from './prompt.js';

// A real end-to-end check of the cover image endpoints, against the RUNNING API and the REAL Cloudinary.
// It prints results only. It never prints the password, the session cookie, the API key,
// the API secret or a signature. It deletes everything it uploads.

const API_URL = `http://localhost:${process.env.PORT ?? 4000}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

interface SignedUpload {
  url: string;
  apiKey: string;
  timestamp: number;
  publicId: string;
  uploadPreset: string;
  signature: string;
}

interface TestFile {
  bytes: Buffer;
  type: string;
  name: string;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

// Builds a PNG by hand. "noise" fills it with random pixels, which do not compress,
// so a big image really is big on disk.
function makePng(width: number, height: number, noise: boolean): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8 bits per channel
  header[9] = 2; // RGB colour

  const rowLength = 1 + width * 3;
  const raw = Buffer.alloc(rowLength * height);
  for (let y = 0; y < height; y++) {
    const start = y * rowLength; // the first byte of each row is the filter type: 0
    if (noise) {
      randomBytes(width * 3).copy(raw, start + 1);
    } else {
      for (let x = 0; x < width; x++) {
        raw[start + 1 + x * 3] = 232;
        raw[start + 2 + x * 3] = 117;
        raw[start + 3 + x * 3] = 36;
      }
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A well-known one-pixel GIF. GIF is a format our preset must refuse.
const GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

const results: Array<{ name: string; ok: boolean }> = [];

function check(name: string, ok: boolean, detail = ''): boolean {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` (${detail})` : ''}`);
  return ok;
}

let cookie = '';

async function api(
  method: string,
  path: string,
  body?: unknown,
  withCookie = true,
): Promise<{ status: number; data: Json }> {
  const headers: Record<string, string> = {};
  if (withCookie && cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: Json = await response.json().catch(() => null);
  return { status: response.status, data };
}

// Sends a file straight to Cloudinary using only what the API gave us.
// "sentAs" can differ from the signed name, so we can test tampering.
async function upload(
  signed: SignedUpload,
  file: TestFile,
  sentAs: string = signed.publicId,
): Promise<{ ok: boolean; status: number }> {
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(file.bytes)], { type: file.type }),
    file.name,
  );
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('public_id', sentAs);
  form.append('upload_preset', signed.uploadPreset);
  form.append('signature', signed.signature);

  const response = await fetch(signed.url, { method: 'POST', body: form }).catch(
    () => null,
  );
  // The answer is not read, because Cloudinary's answers can contain signatures.
  return { ok: response?.ok ?? false, status: response?.status ?? 0 };
}

async function main(): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error('This script must be run in an interactive terminal.');
    return 1;
  }

  const configResult = readCloudinaryConfig(process.env);
  if (!configResult.ok) {
    for (const problem of configResult.problems) console.error(`- ${problem}`);
    return 1;
  }
  const { cloudName, apiKey, apiSecret } = configResult.config;
  const cloudinary = new CloudinaryClient();

  const health = await fetch(`${API_URL}/health`).catch(() => null);
  if (!health?.ok) {
    console.error(`The API is not answering at ${API_URL}. Start it with "pnpm dev:api" first.`);
    return 1;
  }

  const email = await ask('Restaurant owner email: ', false);
  let password = await ask('Password (typed hidden): ', true);

  const login = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  }).catch(() => null);
  password = '';

  if (!login?.ok) {
    console.error(`Log in failed (HTTP ${login?.status ?? 'none'}).`);
    return 1;
  }
  const session = login.headers
    .getSetCookie()
    .find((value) => value.startsWith('salekfeg_session='));
  if (!session) {
    console.error('The API did not set a session cookie.');
    return 1;
  }
  cookie = session.split(';')[0];

  const mine = await api('GET', '/me/restaurant');
  const restaurant: Json = mine.data?.restaurant;
  if (!restaurant || restaurant.status !== 'APPROVED') {
    console.error('This account needs an APPROVED restaurant for this check.');
    return 1;
  }
  if (restaurant.imageUrl) {
    console.error(
      'This restaurant already has an image. Remove it first, so this check cannot delete a real one.',
    );
    return 1;
  }
  const slug: string = restaurant.slug;

  const created: string[] = [];
  let current: string | null = null;
  let restaurantId = '';

  const listStored = async (): Promise<number> => {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image/upload?prefix=${encodeURIComponent(`restaurants/${restaurantId}/`)}&max_results=50`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`,
        },
      },
    ).catch(() => null);
    const body: Json = await response?.json().catch(() => null);
    return Array.isArray(body?.resources) ? body.resources.length : -1;
  };

  const sign = async (): Promise<SignedUpload | null> => {
    const answer = await api('POST', '/me/restaurant/image/signature');
    return answer.status === 200 ? (answer.data?.upload as SignedUpload) : null;
  };

  const small: TestFile = { bytes: makePng(8, 8, false), type: 'image/png', name: 'cover.png' };

  try {
    // Not logged in
    const anon = await api('POST', '/me/restaurant/image/signature', undefined, false);
    check('asking for a signature without logging in is refused (401)', anon.status === 401);

    // A valid upload, start to finish
    const first = await sign();
    if (!check('the signature endpoint answers 200 for the owner', first !== null)) {
      return 1;
    }
    const up1 = first as SignedUpload;
    restaurantId = up1.publicId.split('/')[1] ?? '';
    check(
      'the file name is inside this restaurant folder',
      new RegExp(`^restaurants/${restaurantId}/cover-[0-9a-f]{12}$`).test(up1.publicId) &&
        /^[0-9a-f-]{36}$/.test(restaurantId),
    );
    check(
      'the answer does not contain the API secret',
      !JSON.stringify(up1).includes(apiSecret),
    );

    const u1 = await upload(up1, small);
    if (u1.ok) created.push(up1.publicId);
    check('Cloudinary accepts the signed upload', u1.ok, `HTTP ${u1.status}`);

    const expectedUrl = buildImageUrl(cloudName, up1.publicId);
    const c1 = await api('POST', '/me/restaurant/image', { publicId: up1.publicId });
    check(
      'confirming answers 200 with the address we build ourselves',
      c1.status === 200 && c1.data?.imageUrl === expectedUrl,
      `HTTP ${c1.status}`,
    );
    if (c1.status === 200) current = up1.publicId;

    const pub = await api('GET', `/restaurants/${encodeURIComponent(slug)}`, undefined, false);
    check(
      'the public restaurant API shows the image address',
      pub.status === 200 && pub.data?.imageUrl === expectedUrl,
      `HTTP ${pub.status}`,
    );

    let delivery = await fetch(expectedUrl).catch(() => null);
    if (!delivery?.ok) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      delivery = await fetch(expectedUrl).catch(() => null);
    }
    check('the address delivers the image', delivery?.ok === true, `HTTP ${delivery?.status ?? 'none'}`);

    // Attacks, each expected to fail
    const foreign = await api('POST', '/me/restaurant/image', {
      publicId: `restaurants/${randomUUID()}/cover-abcdef012345`,
    });
    check("confirming another restaurant's file name is refused (400)", foreign.status === 400, `HTTP ${foreign.status}`);

    const never = await api('POST', '/me/restaurant/image', {
      publicId: `restaurants/${restaurantId}/cover-000000000000`,
    });
    check('confirming a name that was never uploaded is refused (400)', never.status === 400, `HTTP ${never.status}`);

    const extra = await api('POST', '/me/restaurant/image', {
      publicId: up1.publicId,
      imageUrl: 'http://evil.example/x.png',
    });
    check('sending a web address in the confirm request is refused (400)', extra.status === 400, `HTTP ${extra.status}`);

    const afterAttacks = await api('GET', '/me/restaurant');
    check('the saved image is unchanged after those attacks', afterAttacks.data?.restaurant?.imageUrl === expectedUrl);

    const gifSigned = await sign();
    if (gifSigned) {
      const gif = await upload(gifSigned, { bytes: GIF, type: 'image/gif', name: 'x.gif' });
      if (gif.ok) created.push(gifSigned.publicId);
      check('Cloudinary refuses a GIF', !gif.ok, `HTTP ${gif.status}`);
    }

    const tamperSigned = await sign();
    if (tamperSigned) {
      const other = `restaurants/${restaurantId}/cover-ffffffffffff`;
      const tampered = await upload(tamperSigned, small, other);
      if (tampered.ok) created.push(other);
      check('a signature cannot be used for a different file name', !tampered.ok, `HTTP ${tampered.status}`);
    }

    // A large image
    const bigSigned = await sign();
    if (bigSigned) {
      const big = makePng(1600, 1600, true);
      console.log(`INFO: uploading a ${(big.length / 1024 / 1024).toFixed(1)} MB test image...`);
      const bigUpload = await upload(bigSigned, { bytes: big, type: 'image/png', name: 'big.png' });
      if (!bigUpload.ok) {
        console.log(
          `INFO: Cloudinary refused the large file itself (HTTP ${bigUpload.status}), so our own 5 MB check could not be tried here. The automated tests cover it.`,
        );
      } else {
        created.push(bigSigned.publicId);
        const stored = await cloudinary.getImage(bigSigned.publicId);
        const confirmBig = await api('POST', '/me/restaurant/image', { publicId: bigSigned.publicId });
        if (stored && stored.bytes > MAX_IMAGE_BYTES) {
          check(
            `an image over 5 MB (${stored.bytes} bytes) is refused (400)`,
            confirmBig.status === 400,
            `HTTP ${confirmBig.status}`,
          );
          check(
            'and its file is deleted from Cloudinary',
            (await cloudinary.getImage(bigSigned.publicId)) === null,
          );
        } else {
          console.log(
            `INFO: Cloudinary stored it as ${stored?.bytes ?? '?'} bytes, under 5 MB, so the API accepted it. The oversize rule is covered by the automated tests.`,
          );
          if (confirmBig.status === 200) current = bigSigned.publicId;
        }
      }
    }

    // Replace the image
    const replaceSigned = await sign();
    if (replaceSigned && current) {
      const previous = current;
      const up = await upload(replaceSigned, small);
      if (up.ok) created.push(replaceSigned.publicId);
      const replaced = await api('POST', '/me/restaurant/image', { publicId: replaceSigned.publicId });
      check('replacing the image answers 200', replaced.status === 200, `HTTP ${replaced.status}`);
      if (replaced.status === 200) {
        current = replaceSigned.publicId;
        check('the old image was deleted from Cloudinary', (await cloudinary.getImage(previous)) === null);
        check('the new image is stored in Cloudinary', (await cloudinary.getImage(current)) !== null);
      }
    }

    // Remove the image
    const removed = await api('DELETE', '/me/restaurant/image');
    check('removing the image answers 200', removed.status === 200, `HTTP ${removed.status}`);
    const pubAfter = await api('GET', `/restaurants/${encodeURIComponent(slug)}`, undefined, false);
    check('the public API no longer shows an image', pubAfter.data?.imageUrl === null);
    if (current) {
      check('the removed file is gone from Cloudinary', (await cloudinary.getImage(current)) === null);
    }
  } finally {
    // Leave nothing behind, even if a step above crashed.
    await api('DELETE', '/me/restaurant/image').catch(() => null);
    for (const id of created) {
      await cloudinary.deleteImage(id).catch(() => null);
    }
    if (restaurantId) {
      const left = await listStored();
      check('Cloudinary holds no images for this restaurant afterwards', left === 0, `${left} found`);
    }
  }

  const failed = results.filter((item) => !item.ok);
  console.log('');
  if (failed.length === 0) {
    console.log(`RESULT: all ${results.length} checks passed.`);
    return 0;
  }
  console.log(`RESULT: ${failed.length} of ${results.length} checks FAILED:`);
  for (const item of failed) console.log(`  - ${item.name}`);
  return 1;
}

async function run(): Promise<number> {
  try {
    return await main();
  } catch (error) {
    if (error instanceof CancelledError) {
      console.error('Cancelled.');
      return 1;
    }
    // Only the kind of error is shown. Details could include sensitive information.
    console.error(`Something went wrong (${error instanceof Error ? error.name : 'Error'}).`);
    return 1;
  }
}

process.exitCode = await run();