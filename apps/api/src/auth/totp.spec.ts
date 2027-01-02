import { describe, expect, it } from 'vitest';
import { base32, matchingStep, totpCode } from './totp.js';

// The published test key from RFC 6238.
const secret = Buffer.from('12345678901234567890');

describe('authenticator codes', () => {
  it('matches the published examples', () => {
    expect(totpCode(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(base32(secret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('allows a little clock drift and no more', () => {
    expect(matchingStep(secret, '287082', 89_000)).toBe(1);
    expect(matchingStep(secret, '287082', 150_000)).toBeUndefined();
  });
});
