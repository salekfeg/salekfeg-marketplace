import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '../generated/prisma/client.js';
import { ROLES_METADATA_KEY } from './roles.decorator.js';
import type { AuthenticatedRequest } from './session-auth.guard.js';

export const FORBIDDEN_MESSAGE = 'You do not have permission to do this';

// Allows the request only if the logged-in user holds at least one of the roles
// listed by @Roles(). Run it AFTER SessionAuthGuard, which identifies the user.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowedRoles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    // A guarded route with no roles listed is a mistake. Refuse, never allow.
    if (!allowedRoles || allowedRoles.length === 0) {
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userRoles: Role[] = request.user?.roles ?? [];

    if (!allowedRoles.some((role) => userRoles.includes(role))) {
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    // Administrators must also have passed the second step in this sign-in.
    if (allowedRoles.includes('ADMIN') && request.twoFactorVerified === false) {
      throw new ForbiddenException({
        error: 'TWO_FACTOR_REQUIRED',
        message: 'Enter your authenticator code on the Administration page.',
      });
    }

    return true;
  }
}
