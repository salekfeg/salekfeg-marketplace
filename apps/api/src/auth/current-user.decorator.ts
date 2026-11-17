import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from './session-auth.guard.js';
import type { AuthenticatedUser } from './sessions.service.js';

// Gives a route the logged-in user. Only use it on routes behind SessionAuthGuard.
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
