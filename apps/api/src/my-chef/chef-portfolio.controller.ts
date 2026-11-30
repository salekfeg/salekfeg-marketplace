import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ConfirmCoverImageDto } from '../images/cover-image.dto.js';
import { ChefPortfolioService } from './chef-portfolio.service.js';

// At most 20 signatures or confirmations per hour from one IP address, and 60 removals.
const UPLOAD_LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };
const REMOVE_LIMIT = { default: { limit: 60, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN gallery. There is no profile id in any URL:
// it always comes from the session, so nobody can reach another chef's gallery.
@Controller('me/chef/portfolio')
@UseGuards(SessionAuthGuard)
export class ChefPortfolioController {
  constructor(private readonly portfolio: ChefPortfolioService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.portfolio.list(user);
  }

  @Throttle(UPLOAD_LIMIT)
  @Post('signature')
  @HttpCode(HttpStatus.OK)
  signature(@CurrentUser() user: AuthenticatedUser) {
    return this.portfolio.createSignature(user);
  }

  // The body is the same as for a restaurant cover: only the file name we gave the browser.
  @Throttle(UPLOAD_LIMIT)
  @Post()
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmCoverImageDto,
    @Req() req: Request,
  ) {
    return this.portfolio.confirm(user, dto.publicId, req.ip);
  }

  @Throttle(REMOVE_LIMIT)
  @Delete(':id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.portfolio.remove(user, id, req.ip);
  }
}