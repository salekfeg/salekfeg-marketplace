import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FORBIDDEN_MESSAGE, RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';
import type { AuthenticatedRequest } from './session-auth.guard.js';

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  // Builds a fake request context for a route marked with the given roles.
  function contextFor(
    allowed: Array<'CUSTOMER' | 'RESTAURANT_OWNER' | 'HOME_CHEF' | 'ADMIN'>,
    userRoles: string[] | null,
  ) {
    class FakeController {
      route() {}
    }
    if (allowed.length > 0) {
      Roles(...allowed)(
        FakeController.prototype,
        'route',
        Object.getOwnPropertyDescriptor(FakeController.prototype, 'route')!,
      );
    }

    const request = {
      user: userRoles === null ? undefined : { id: 'u1', roles: userRoles },
    } as unknown as AuthenticatedRequest;

    return {
      getHandler: () => FakeController.prototype.route,
      getClass: () => FakeController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it('allows a user who holds the required role', () => {
    expect(guard.canActivate(contextFor(['ADMIN'], ['CUSTOMER', 'ADMIN']))).toBe(true);
  });

  it('allows a user who holds any one of several allowed roles', () => {
    expect(
      guard.canActivate(contextFor(['HOME_CHEF', 'RESTAURANT_OWNER'], ['RESTAURANT_OWNER'])),
    ).toBe(true);
  });

  it('refuses a user who lacks the required role', () => {
    expect(() => guard.canActivate(contextFor(['ADMIN'], ['CUSTOMER']))).toThrow(
      ForbiddenException,
    );
  });

  it('refuses a request with no logged-in user', () => {
    expect(() => guard.canActivate(contextFor(['ADMIN'], null))).toThrow(
      ForbiddenException,
    );
  });

  it('refuses everyone when a guarded route lists no roles', () => {
    expect(() => guard.canActivate(contextFor([], ['ADMIN']))).toThrow(
      ForbiddenException,
    );
  });

  it('uses the same message for every refusal', () => {
    const messages = [
      contextFor(['ADMIN'], ['CUSTOMER']),
      contextFor(['ADMIN'], null),
      contextFor([], ['ADMIN']),
    ].map((context) => {
      try {
        guard.canActivate(context);
        return 'no error';
      } catch (error) {
        return (error as Error).message;
      }
    });

    expect(messages).toEqual([FORBIDDEN_MESSAGE, FORBIDDEN_MESSAGE, FORBIDDEN_MESSAGE]);
  });
});
