import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

// Standard time-based codes (RFC 6238), as used by Google and Microsoft Authenticator.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? [])
    .map((chunk) => ALPHABET[parseInt(chunk.padEnd(5, '0'), 2)])
    .join('');
}

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', secret).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  const value = (hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
}

// The step a code belongs to, allowing 30 seconds of clock drift either way.
export function matchingStep(secret: Buffer, code: string, now = Date.now()) {
  const current = Math.floor(now / 30_000);
  return [current - 1, current, current + 1].find(
    (s) => totpCode(secret, s) === code,
  );
}

// Secrets are encrypted at rest, so a copy of the database alone cannot make codes.
function key(): Buffer {
  const value = process.env.TWO_FACTOR_KEY?.trim();
  if (!value || value.length < 32) {
    throw new Error('TWO_FACTOR_KEY must be set to at least 32 characters.');
  }
  return createHash('sha256').update(value).digest();
}

export function seal(secret: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function unseal(sealed: string): Buffer {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}
