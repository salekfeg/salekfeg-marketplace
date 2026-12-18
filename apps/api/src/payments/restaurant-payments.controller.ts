import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { RestaurantPaymentsService } from './restaurant-payments.service.js';

// At most 20 Stripe calls an hour from one IP address.
const STRIPE_LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };

// The restaurant always comes from the session, never from the request.
@Controller('me/restaurant/payments')
@UseGuards(SessionAuthGuard)
export class RestaurantPaymentsController {
  constructor(private readonly payments: RestaurantPaymentsService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.get(user);
  }

  @Throttle(STRIPE_LIMIT)
  @Post('refresh')
  @HttpCode(200)
  refresh(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.refresh(user);
  }

  @Throttle(STRIPE_LIMIT)
  @Post('onboarding')
  @HttpCode(200)
  onboarding(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.startOnboarding(user);
  }
}
