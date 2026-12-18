import {
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { CommissionPolicyService } from './commission-policy.service.js';

// At most 20 agreements per hour from one IP address.
const WRITE_LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };

// The restaurant always comes from the session, never from the request.
@Controller('me/restaurant/commission-policy')
@UseGuards(SessionAuthGuard)
export class CommissionPolicyController {
  constructor(private readonly policy: CommissionPolicyService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.policy.get(user);
  }

  @Throttle(WRITE_LIMIT)
  @Post('accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.policy.accept(user, req.ip);
  }
}
