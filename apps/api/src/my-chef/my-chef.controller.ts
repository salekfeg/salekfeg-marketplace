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
import { ChefDetailsDto, SubmitChefDto } from './chef-details.dto.js';
import { MyChefService } from './my-chef.service.js';

// Everything here is about the logged-in user's OWN chef profile. There is no id in any URL:
// the owner always comes from the session, so nobody can reach someone else's application.
@Controller('me/chef')
@UseGuards(SessionAuthGuard)
export class MyChefController {
  constructor(private readonly chefs: MyChefService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.chefs.getOwn(user.id);
  }

  // At most 10 per hour from one IP address.
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @UseGuards(VerifiedEmailGuard)
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChefDetailsDto,
    @Req() req: Request,
  ) {
    return this.chefs.create(user, dto, req.ip);
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChefDetailsDto,
    @Req() req: Request,
  ) {
    return this.chefs.update(user, dto, req.ip);
  }

  // At most 10 per hour from one IP address.
  // The body is only here so the validation pipe insists on the food safety declaration.
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @UseGuards(VerifiedEmailGuard)
  @Post('submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Body() _declaration: SubmitChefDto,
    @Req() req: Request,
  ) {
    return this.chefs.submit(user, req.ip);
  }
}