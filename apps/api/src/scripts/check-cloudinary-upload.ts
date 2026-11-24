import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { readCloudinaryConfig } from '../images/cloudinary-config.js';
import {
  buildImageUrl,
  signParams,
  type SignatureAlgorithm,
} from '../images/cloudinary-signature.js';
import { UPLOAD_PRESET_NAME } from '../images/image-rules.js';

// A real end-to-end check of signed uploads. It uploads a tiny test image, checks that Cloudinary
// REFUSES uploads that break our rules, and then deletes everything it uploaded.
// It prints results only. It never prints the API key, the API secret or a signature.

// A one-pixel orange PNG, built by hand so there is nothing to download.
function makePng(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0); // width
  header.writeUInt32BE(1, 4); // height
  header[8] = 8; // 8 bits per channel
  header[9] = 2; // RGB colour
  const pixel = Buffer.from([0, 232, 117, 36]); // filter byte, then orange
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixel)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A well-known one-pixel GIF. GIF is a format our preset must refuse.
const GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

interface UploadOutcome {
  ok: boolean;
  status: number;
  message: string | null;
}

function messageFrom(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: { message?: unknown } }).error;
    if (typeof error?.message === 'string') return error.message.slice(0, 200);
  }
  return null;
}

async function main(): Promise<number> {
  const configResult = readCloudinaryConfig(process.env);
  if (!configResult.ok) {
    for (const problem of configResult.problems) console.error(`- ${problem}`);
    return 1;
  }
  const { cloudName, apiKey, apiSecret } = configResult.config;
  const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}`;
  const adminHeaders = {
    Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`,
  };

  const uploaded: string[] = [];
  let failures = 0;
  const fail = (text: string) => {
    failures++;
    console.error(`FAIL: ${text}`);
  };

  // Sends one upload. "signedFor" is the file name the signature covers.
  // "sentAs" is the file name actually sent, which can differ so we can test tampering.
  async function upload(
    algorithm: SignatureAlgorithm,
    signedFor: string,
    sentAs: string,
    file: { bytes: Buffer; type: string; name: string },
  ): Promise<UploadOutcome> {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signParams(
      { public_id: signedFor, timestamp, upload_preset: UPLOAD_PRESET_NAME },
      apiSecret,
      algorithm,
    );
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    form.append('api_key', apiKey);
    form.append('timestamp', timestamp);
    form.append('public_id', sentAs);
    form.append('upload_preset', UPLOAD_PRESET_NAME);
    form.append('signature', signature);

    const response = await fetch(`${base}/image/upload`, {
      method: 'POST',
      body: form,
    }).catch(() => null);
    if (!response) return { ok: false, status: 0, message: 'could not reach Cloudinary' };

    const body: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const id =
        typeof body === 'object' && body !== null && 'public_id' in body
          ? String((body as { public_id: unknown }).public_id)
          : sentAs;
      uploaded.push(id);
    }
    return { ok: response.ok, status: response.status, message: messageFrom(body) };
  }

  const newName = () => `test-uploads/salekfeg-check-${randomBytes(6).toString('hex')}`;
  const png = { bytes: makePng(), type: 'image/png', name: 'check.png' };

  // 1. Which signature algorithm does the upload endpoint accept?
  let working: SignatureAlgorithm | null = null;
  let goodId = '';
  for (const algorithm of ['sha256', 'sha1'] as const) {
    const id = newName();
    const outcome = await upload(algorithm, id, id, png);
    if (outcome.ok) {
      console.log(`${algorithm.toUpperCase()} signed upload: accepted`);
      working = algorithm;
      goodId = id;
      break;
    }
    console.log(
      `${algorithm.toUpperCase()} signed upload: refused (HTTP ${outcome.status}) ${outcome.message ?? ''}`,
    );
  }
  if (!working) {
    fail('no signature algorithm was accepted');
  } else {
    // 2. Ask Cloudinary what it stored, the way our API will before saving an image.
    const path = goodId.split('/').map(encodeURIComponent).join('/');
    const details = await fetch(`${base}/resources/image/upload/${path}`, {
      headers: adminHeaders,
    }).catch(() => null);
    if (details?.ok) {
      const info = (await details.json()) as {
        format?: string;
        bytes?: number;
        width?: number;
        height?: number;
      };
      console.log(
        `Stored: ${info.width}x${info.height} ${info.format}, ${info.bytes} bytes (our API will read these before saving)`,
      );
    } else {
      fail(`could not read the stored image back (HTTP ${details?.status ?? 'none'})`);
    }

    // 3. Does the public address we build actually deliver the image?
    let delivery = await fetch(buildImageUrl(cloudName, goodId)).catch(() => null);
    if (delivery && !delivery.ok) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      delivery = await fetch(buildImageUrl(cloudName, goodId)).catch(() => null);
    }
    console.log(`Delivery address: HTTP ${delivery?.status ?? 'none'}`);
    if (!delivery?.ok) fail('the image address did not deliver the image');

    // 4. A signature for one file name must not work for another. This is what stops a user
    //    from writing into another restaurant's folder.
    const signedName = newName();
    const otherName = newName();
    const tampered = await upload(working, signedName, otherName, png);
    if (tampered.ok) {
      fail('an upload to a DIFFERENT file name than the one signed was accepted');
    } else {
      console.log(`Upload to a different name than signed: refused (good) - ${tampered.message ?? tampered.status}`);
    }

    // 5. A format we do not allow must be refused, even with a valid signature.
    const gifName = newName();
    const gif = await upload(working, gifName, gifName, {
      bytes: GIF,
      type: 'image/gif',
      name: 'check.gif',
    });
    if (gif.ok) {
      fail('a GIF was accepted, so the preset does not enforce allowed formats');
    } else {
      console.log(`GIF upload: refused (good) - ${gif.message ?? gif.status}`);
    }
  }

  // 6. Delete everything this script uploaded.
  if (uploaded.length > 0) {
    const params = new URLSearchParams();
    for (const id of uploaded) params.append('public_ids[]', id);
    const removed = await fetch(`${base}/resources/image/upload?${params.toString()}`, {
      method: 'DELETE',
      headers: adminHeaders,
    }).catch(() => null);
    if (removed?.ok) {
      console.log(`Cleaned up ${uploaded.length} test image(s).`);
    } else {
      fail(
        `could not delete the test image(s). Please delete the "test-uploads" folder in the Cloudinary Media Library by hand.`,
      );
    }
  }

  console.log('');
  if (failures === 0 && working) {
    console.log('RESULT: all checks passed.');
    console.log(`Signature algorithm to use: ${working}`);
    return 0;
  }
  console.log(`RESULT: ${failures} check(s) failed.`);
  return 1;
}

process.exitCode = await main();