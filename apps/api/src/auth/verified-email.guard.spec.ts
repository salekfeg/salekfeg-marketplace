import { describe, expect, it } from 'vitest';
import { VerifiedEmailGuard } from './verified-email.guard.js';

const run = (emailVerifiedAt: Date | null) =>
  new VerifiedEmailGuard({
    user: { findUnique: async () => ({ emailVerifiedAt }) },
  } as never).canActivate({
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u' } }) }),
  } as never);

describe('VerifiedEmailGuard', () => {
  it('stops an unconfirmed email and lets a confirmed one through', async () => {
    await expect(run(null)).rejects.toMatchObject({ status: 403 });
    await expect(run(new Date())).resolves.toBe(true);
  });
});
