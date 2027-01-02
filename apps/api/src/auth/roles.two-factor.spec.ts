import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { RolesGuard } from './roles.guard.js';

const run = (role: string, twoFactorVerified: boolean) =>
  new RolesGuard({
    getAllAndOverride: () => [role],
  } as unknown as Reflector).canActivate({
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({
      getRequest: () => ({ user: { roles: [role] }, twoFactorVerified }),
    }),
  } as never);

describe('admin routes', () => {
  it('need the second step', () => {
    expect(() => run('ADMIN', false)).toThrow();
    expect(run('ADMIN', true)).toBe(true);
    expect(run('CUSTOMER', false)).toBe(true);
  });
});
