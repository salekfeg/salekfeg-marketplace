import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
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
import { ChefPackagesService } from './chef-packages.service.js';
import { CreatePackageDto, UpdatePackageDto } from './package.dto.js';

// At most 120 package changes per hour from one IP address.
const WRITE_LIMIT = { default: { limit: 120, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN packages. There is no profile id in any URL:
// it always comes from the session, so nobody can reach another chef's packages.
@Controller('me/chef/packages')
@UseGuards(SessionAuthGuard)
export class ChefPackagesController {
  constructor(private readonly packages: ChefPackagesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.packages.list(user);
  }

  @Throttle(WRITE_LIMIT)
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePackageDto,
    @Req() req: Request,
  ) {
    return this.packages.create(user, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdatePackageDto,
    @Req() req: Request,
  ) {
    return this.packages.update(user, id, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Delete(':id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.packages.remove(user, id, req.ip);
  }
}