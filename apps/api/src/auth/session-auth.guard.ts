import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { extractSessionToken } from './session-cookie.js';
import { SessionsService, type AuthenticatedUser } from './sessions.service.js';

// The one and only message for every kind of failed authentication.
export const AUTH_REQUIRED_MESSAGE = 'Authentication required';

// A request that has passed the guard also carries the logged-in user.
export interface AuthenticatedRequest extends Request {
  twoFactorVerified?: boolean;
  user: AuthenticatedUser;
  sessionId: string;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const token = extractSessionToken(request);
    if (!token) {
      throw new UnauthorizedException(AUTH_REQUIRED_MESSAGE);
    }

    const validated = await this.sessions.validate(token);
    if (!validated) {
      // Missing, unknown, expired and suspended all look identical to the caller.
      throw new UnauthorizedException(AUTH_REQUIRED_MESSAGE);
    }

    request.user = validated.user;
    request.sessionId = validated.sessionId;
    request.twoFactorVerified = validated.twoFactorVerified;
    return true;
  }
}
