import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListAdminChefsQuery, ReviewReasonDto } from './admin-chefs.dto.js';
import { AdminChefsService } from './admin-chefs.service.js';

// Administrators only. The guards run in this order: first "who are you?", then "are you an admin?".
@Controller('admin/chefs')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminChefsController {
  constructor(private readonly chefs: AdminChefsService) {}

  @Get()
  list(@Query() query: ListAdminChefsQuery) {
    return this.chefs.list(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.chefs.get(id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.chefs.approve(admin, id, req.ip);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReviewReasonDto,
    @Req() req: Request,
  ) {
    return this.chefs.reject(admin, id, body.reason, req.ip);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReviewReasonDto,
    @Req() req: Request,
  ) {
    return this.chefs.suspend(admin, id, body.reason, req.ip);
  }

  @Post(':id/reinstate')
  @HttpCode(HttpStatus.OK)
  reinstate(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.chefs.reinstate(admin, id, req.ip);
  }
}