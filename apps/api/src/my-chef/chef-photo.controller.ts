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
import { ConfirmCoverImageDto } from '../images/cover-image.dto.js';
import { ChefPhotoService } from './chef-photo.service.js';

// At most 20 requests per hour from one IP address, on each of these endpoints.
const LIMIT = { default: { limit: 20, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN profile. There is no id in any URL:
// the profile always comes from the session.
@Controller('me/chef/photo')
@UseGuards(SessionAuthGuard)
export class ChefPhotoController {
  constructor(private readonly photos: ChefPhotoService) {}

  @Throttle(LIMIT)
  @Post('signature')
  @HttpCode(HttpStatus.OK)
  signature(@CurrentUser() user: AuthenticatedUser) {
    return this.photos.createSignature(user);
  }

  // The body is the same as for a restaurant cover: only the file name we gave the browser.
  @Throttle(LIMIT)
  @Post()
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmCoverImageDto,
    @Req() req: Request,
  ) {
    return this.photos.confirm(user, dto.publicId, req.ip);
  }

  @Throttle(LIMIT)
  @Delete()
  remove(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.photos.remove(user, req.ip);
  }
}