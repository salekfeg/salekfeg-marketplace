import { VerifiedEmailGuard } from '../auth/verified-email.guard.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { MyRestaurantService } from './my-restaurant.service.js';
import { RestaurantDetailsDto } from './restaurant-details.dto.js';

// Everything here is about the logged-in user's OWN restaurant. There is no id in any URL:
// the owner always comes from the session, so nobody can reach someone else's application.
@Controller('me/restaurant')
@UseGuards(SessionAuthGuard)
export class MyRestaurantController {
  constructor(private readonly restaurants: MyRestaurantService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.restaurants.getOwn(user.id);
  }

  // At most 10 per hour from one IP address.
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @UseGuards(VerifiedEmailGuard)
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RestaurantDetailsDto,
    @Req() req: Request,
  ) {
    return this.restaurants.create(user, dto, req.ip);
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RestaurantDetailsDto,
    @Req() req: Request,
  ) {
    return this.restaurants.update(user, dto, req.ip);
  }

  // At most 10 per hour from one IP address.
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @UseGuards(VerifiedEmailGuard)
  @Post('submit')
  @HttpCode(HttpStatus.OK)
  submit(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.restaurants.submit(user, req.ip);
  }
}