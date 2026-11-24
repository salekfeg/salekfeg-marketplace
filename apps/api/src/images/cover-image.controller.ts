import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ConfirmCoverImageDto } from './cover-image.dto.js';
import { CoverImageService } from './cover-image.service.js';

// At most 20 requests per hour from one IP address, on each of these endpoints.
const LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN restaurant. There is no id in any URL:
// the restaurant always comes from the session.
@Controller('me/restaurant/image')
@UseGuards(SessionAuthGuard)
export class CoverImageController {
  constructor(private readonly images: CoverImageService) {}

  @Throttle(LIMIT)
  @Post('signature')
  @HttpCode(HttpStatus.OK)
  signature(@CurrentUser() user: AuthenticatedUser) {
    return this.images.createSignature(user);
  }

  @Throttle(LIMIT)
  @Post()
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmCoverImageDto,
    @Req() req: Request,
  ) {
    return this.images.confirm(user, dto.publicId, req.ip);
  }

  @Throttle(LIMIT)
  @Delete()
  remove(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.images.remove(user, req.ip);
  }
}