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
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  OVERVIEW_RANGES,
  PaymentsOverviewService,
  type OverviewRange,
} from './payments-overview.service.js';
import {
  PAYOUT_TABS,
  PayoutsService,
  type PayoutTab,
} from './payouts.service.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

class PayoutsQuery {
  @IsOptional()
  @IsIn(PAYOUT_TABS)
  tab?: PayoutTab;
}

class OverviewQuery {
  @IsOptional()
  @IsIn(OVERVIEW_RANGES)
  range?: OverviewRange;
}

class ClearProblemDto {
  @Transform(trim)
  @IsString()
  @Length(3, 300)
  note!: string;
}

// At most 60 approvals an hour from one IP address.
const APPROVE_LIMIT = { default: { limit: 60, ttl: 60 * 60 * 1000 } };

// Money leaves Salekfeg only through here, and only for an administrator.
@Controller('admin/payouts')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('ADMIN')
export class PayoutsController {
  constructor(
    private readonly payouts: PayoutsService,
    private readonly overview: PaymentsOverviewService,
  ) {}

  // Totals for the dashboard. Registered before the :reference routes so "overview" is not an order.
  @Get('overview')
  totals(@Query() query: OverviewQuery) {
    return this.overview.overview(query.range ?? '30d');
  }

  @Get()
  list(@CurrentUser() admin: AuthenticatedUser, @Query() query: PayoutsQuery) {
    return this.payouts.list(admin, query.tab ?? 'awaiting_approval');
  }

  @Throttle(APPROVE_LIMIT)
  @Post(':reference/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('reference') reference: string,
    @Req() req: Request,
  ) {
    return this.payouts.approve(admin, reference, req.ip);
  }

  @Post(':reference/clear-problem')
  @HttpCode(200)
  clearProblem(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('reference') reference: string,
    @Body() dto: ClearProblemDto,
    @Req() req: Request,
  ) {
    return this.payouts.clearProblem(admin, reference, dto.note, req.ip);
  }
}
