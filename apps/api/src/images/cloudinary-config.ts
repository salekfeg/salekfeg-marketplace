// Reads and checks the Cloudinary settings. It is used by the image service and by the check script.
// Problem messages name the setting that is wrong. They never contain a value, so they are safe to print.

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export type CloudinaryConfigResult =
  | { ok: true; config: CloudinaryConfig }
  | { ok: false; problems: string[] };

type Env = Record<string, string | undefined>;

const CLOUD_NAME_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;
const API_KEY_PATTERN = /^\d{8,20}$/;
// The secret is only checked for obvious copy-and-paste mistakes: no spaces, a sensible length.
const API_SECRET_PATTERN = /^\S{16,128}$/;

export function readCloudinaryConfig(env: Env): CloudinaryConfigResult {
  const problems: string[] = [];

  const read = (name: string, pattern: RegExp, hint: string): string => {
    const value = env[name]?.trim() ?? '';
    if (value === '') {
      problems.push(`${name} is missing.`);
      return '';
    }
    if (!pattern.test(value)) {
      problems.push(`${name} does not look right (${hint}).`);
      return '';
    }
    return value;
  };

  const cloudName = read(
    'CLOUDINARY_CLOUD_NAME',
    CLOUD_NAME_PATTERN,
    'letters, numbers, hyphens and underscores only',
  );
  const apiKey = read('CLOUDINARY_API_KEY', API_KEY_PATTERN, 'digits only');
  const apiSecret = read(
    'CLOUDINARY_API_SECRET',
    API_SECRET_PATTERN,
    'at least 16 characters, with no spaces or quotes',
  );

  if (problems.length > 0) {
    return { ok: false, problems };
  }
  return { ok: true, config: { cloudName, apiKey, apiSecret } };
}