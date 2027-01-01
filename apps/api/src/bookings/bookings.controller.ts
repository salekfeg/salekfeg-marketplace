import { VerifiedEmailGuard } from '../auth/verified-email.guard.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  DeclineBookingDto,
  QuoteBookingDto,
  RequestBookingDto,
} from './bookings.dto.js';
import { BookingsService } from './bookings.service.js';

// At most 20 booking requests an hour from one IP address.
const REQUEST_LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };

@Controller('bookings')
@UseGuards(SessionAuthGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Throttle(REQUEST_LIMIT)
  @UseGuards(VerifiedEmailGuard)
  @Post()
  request(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestBookingDto,
    @Req() req: Request,
  ) {
    return this.bookings.request(user, dto, req.ip);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.bookings.listMine(user);
  }

  @Post(':reference/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') ref: string,
    @Req() req: Request,
  ) {
    return this.bookings.approve(user, ref, req.ip);
  }

  @Post(':reference/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') ref: string,
    @Req() req: Request,
  ) {
    return this.bookings.cancelMine(user, ref, req.ip);
  }
}

@Controller('me/chef/bookings')
@UseGuards(SessionAuthGuard)
export class ChefBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.bookings.listForChef(user);
  }

  @Post(':reference/quote')
  @HttpCode(200)
  quote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') ref: string,
    @Body() dto: QuoteBookingDto,
    @Req() req: Request,
  ) {
    return this.bookings.quote(
      user,
      ref,
      dto.priceInPence,
      req.ip,
      dto.ingredientsInPence,
    );
  }

  @Post(':reference/decline')
  @HttpCode(200)
  decline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') ref: string,
    @Body() dto: DeclineBookingDto,
    @Req() req: Request,
  ) {
    return this.bookings.decline(user, ref, dto.reason, req.ip);
  }

  @Post(':reference/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') ref: string,
    @Req() req: Request,
  ) {
    return this.bookings.cancelAsChef(user, ref, req.ip);
  }
}
