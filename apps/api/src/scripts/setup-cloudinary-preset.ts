import 'dotenv/config';
import { readCloudinaryConfig } from '../images/cloudinary-config.js';
import {
  ALLOWED_FORMATS,
  MAX_IMAGE_DIMENSION,
  UPLOAD_PRESET_NAME,
} from '../images/image-rules.js';

// Creates the SIGNED upload preset in Cloudinary, if it is not there yet.
// It prints the cloud name and results only. It never prints the API key or the API secret.

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function errorMessage(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: { message?: unknown } }).error;
    if (typeof error?.message === 'string') return error.message.slice(0, 200);
  }
  return null;
}

async function main(): Promise<number> {
  const result = readCloudinaryConfig(process.env);
  if (!result.ok) {
    for (const problem of result.problems) console.error(`- ${problem}`);
    return 1;
  }

  const { cloudName, apiKey, apiSecret } = result.config;
  const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}`;
  const headers = {
    Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`,
  };

  const existing = await fetch(
    `${base}/upload_presets/${encodeURIComponent(UPLOAD_PRESET_NAME)}`,
    { headers },
  ).catch(() => null);
  if (!existing) {
    console.error('Could not reach Cloudinary. Check your internet connection.');
    return 1;
  }

  if (existing.ok) {
    const body = (await readJson(existing)) as {
      unsigned?: boolean;
      settings?: unknown;
    } | null;
    // An unsigned preset lets anyone upload without a signature, so we refuse to rely on it.
    if (body?.unsigned === true) {
      console.error(
        `The preset "${UPLOAD_PRESET_NAME}" exists but is UNSIGNED, which would let anyone upload.`,
      );
      console.error(
        'Delete it or switch it to Signed in the Cloudinary console, then run this again.',
      );
      return 1;
    }
    console.log(`The upload preset "${UPLOAD_PRESET_NAME}" already exists and is signed.`);
    console.log(`Its settings: ${JSON.stringify(body?.settings ?? {})}`);
    return 0;
  }

  if (existing.status !== 404) {
    console.error(`Cloudinary answered with HTTP ${existing.status}.`);
    const message = errorMessage(await readJson(existing));
    if (message) console.error(`Cloudinary said: ${message}`);
    return 1;
  }

  const created = await fetch(`${base}/upload_presets`, {
    method: 'POST',
    headers,
    body: new URLSearchParams({
      name: UPLOAD_PRESET_NAME,
      unsigned: 'false',
      allowed_formats: ALLOWED_FORMATS.join(','),
      transformation: `c_limit,w_${MAX_IMAGE_DIMENSION},h_${MAX_IMAGE_DIMENSION}`,
    }),
  }).catch(() => null);
  if (!created) {
    console.error('Could not reach Cloudinary. Check your internet connection.');
    return 1;
  }

  if (!created.ok) {
    console.error(`Cloudinary refused to create the preset (HTTP ${created.status}).`);
    const message = errorMessage(await readJson(created));
    if (message) console.error(`Cloudinary said: ${message}`);
    console.error(
      'If this keeps failing, create the preset in the Cloudinary console instead (steps are in the chat).',
    );
    return 1;
  }

  console.log(`Created the signed upload preset "${UPLOAD_PRESET_NAME}".`);
  console.log('Run this script again to see its settings.');
  return 0;
}

process.exitCode = await main();