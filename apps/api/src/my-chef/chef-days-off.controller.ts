import {
  Body,
  Controller,
  Delete,
  Get,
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
import { ChefDaysOffService } from './chef-days-off.service.js';
import { AddDayOffDto } from './day-off.dto.js';

// At most 120 changes per hour from one IP address.
const WRITE_LIMIT = { default: { limit: 120, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN days off. There is no profile id in any URL:
// it always comes from the session, so nobody can reach another chef's calendar.
@Controller('me/chef/days-off')
@UseGuards(SessionAuthGuard)
export class ChefDaysOffController {
  constructor(private readonly daysOff: ChefDaysOffService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.daysOff.list(user);
  }

  @Throttle(WRITE_LIMIT)
  @Post()
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddDayOffDto,
    @Req() req: Request,
  ) {
    return this.daysOff.add(user, dto.date, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Delete(':date')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('date') date: string,
    @Req() req: Request,
  ) {
    return this.daysOff.remove(user, date, req.ip);
  }
}