import 'dotenv/config';
import { readCloudinaryConfig } from '../images/cloudinary-config.js';

// Checks that the Cloudinary settings in apps/api/.env work. It only reads (it lists at most one image).
// It prints the cloud name and a result. It never prints the API key or the API secret.

async function main(): Promise<number> {
  const result = readCloudinaryConfig(process.env);
  if (!result.ok) {
    for (const problem of result.problems) console.error(`- ${problem}`);
    console.error('Fix apps/api/.env and run this again.');
    return 1;
  }

  const { cloudName, apiKey, apiSecret } = result.config;
  const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image?max_results=1`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Basic ${credentials}` },
    });
  } catch {
    console.error(
      'Could not reach Cloudinary. Check your internet connection and try again.',
    );
    return 1;
  }

  const body: unknown = await response.json().catch(() => null);

  if (response.ok) {
    console.log(`Connected to the Cloudinary cloud "${cloudName}".`);
    return 0;
  }

  console.error(`Cloudinary refused the request (HTTP ${response.status}).`);
  if (response.status === 401) {
    console.error('The API key or API secret is probably wrong.');
  } else if (response.status === 404) {
    console.error('The cloud name is probably wrong.');
  }
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: { message?: unknown } }).error;
    if (typeof error?.message === 'string') {
      console.error(`Cloudinary said: ${error.message.slice(0, 200)}`);
    }
  }
  return 1;
}

process.exitCode = await main();