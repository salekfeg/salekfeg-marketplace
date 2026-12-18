import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { AdminOrdersService } from './admin-orders.service.js';

const STATUSES = [
  'PENDING_PAYMENT',
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

class ListAdminOrdersQuery {
  @IsOptional()
  @IsIn(STATUSES)
  status?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^[A-Za-z0-9-]{1,12}$/)
  search?: string;
}

class AdminCancelDto {
  @Transform(trim)
  @IsString()
  @Length(3, 300)
  reason!: string;
}

@Controller('admin/orders')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Get()
  list(@Query() query: ListAdminOrdersQuery) {
    return this.orders.list(query.status, query.search);
  }

  @Post(':reference/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('reference') reference: string,
    @Body() dto: AdminCancelDto,
    @Req() req: Request,
  ) {
    return this.orders.cancel(admin, reference, dto.reason, req.ip);
  }

  @Post(':reference/retry-refund')
  @HttpCode(200)
  retryRefund(@Param('reference') reference: string) {
    return this.orders.retryRefund(reference);
  }
}
