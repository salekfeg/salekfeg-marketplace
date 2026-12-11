import {
  Body,
  Controller,
  Get,
  Patch,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { OpeningHoursDto, OrderingSettingsDto } from './ordering.dto.js';
import { OrderingSettingsService } from './ordering-settings.service.js';

// At most 120 changes per hour from one IP address.
const WRITE_LIMIT = { default: { limit: 120, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN restaurant. There is no restaurant id in any
// URL: it always comes from the session, so nobody can reach another restaurant's settings.
@Controller('me/restaurant')
@UseGuards(SessionAuthGuard)
export class OrderingSettingsController {
  constructor(private readonly settings: OrderingSettingsService) {}

  @Get('ordering')
  getOrdering(@CurrentUser() user: AuthenticatedUser) {
    return this.settings.getSettings(user);
  }

  @Throttle(WRITE_LIMIT)
  @Patch('ordering')
  updateOrdering(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OrderingSettingsDto,
    @Req() req: Request,
  ) {
    return this.settings.updateSettings(user, dto, req.ip);
  }

  @Get('opening-hours')
  getOpeningHours(@CurrentUser() user: AuthenticatedUser) {
    return this.settings.getOpeningHours(user);
  }

  @Throttle(WRITE_LIMIT)
  @Put('opening-hours')
  replaceOpeningHours(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OpeningHoursDto,
    @Req() req: Request,
  ) {
    return this.settings.replaceOpeningHours(user, dto.periods, req.ip);
  }
}