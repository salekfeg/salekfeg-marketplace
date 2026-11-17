import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with Argon2id and never contains the password', async () => {
    const hashed = await service.hash('a-long-enough-password');

    expect(hashed).toMatch(/^\$argon2id\$/);
    expect(hashed).not.toContain('a-long-enough-password');
  });

  it('gives a different hash each time for the same password', async () => {
    const first = await service.hash('a-long-enough-password');
    const second = await service.hash('a-long-enough-password');

    expect(first).not.toBe(second);
  });

  it('accepts the right password', async () => {
    const hashed = await service.hash('a-long-enough-password');

    expect(await service.verify(hashed, 'a-long-enough-password')).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hashed = await service.hash('a-long-enough-password');

    expect(await service.verify(hashed, 'a-different-password')).toBe(false);
  });

  it('returns false for a malformed hash instead of throwing', async () => {
    expect(await service.verify('not-a-real-hash', 'anything')).toBe(false);
  });
});
