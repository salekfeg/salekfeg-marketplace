import { VerifiedEmailGuard } from '../auth/verified-email.guard.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { OrdersService } from './orders.service.js';
import {
  PlaceOrderDto,
  QuoteOrderDto,
  ReportProblemDto,
} from './place-order.dto.js';

// At most 30 order attempts per hour from one IP address.
const PLACE_LIMIT = { default: { limit: 30, ttl: 60 * 60 * 1000 } };

@Controller('orders')
@UseGuards(SessionAuthGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Throttle(PLACE_LIMIT)
  @UseGuards(VerifiedEmailGuard)
  @Post()
  place(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlaceOrderDto,
    @Req() req: Request,
  ) {
    return this.orders.place(user, dto, req.ip);
  }

  @Post('quote')
  @HttpCode(200)
  quote(@Body() dto: QuoteOrderDto) {
    return this.orders.quote(dto);
  }

  @Post(':reference/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
    @Req() req: Request,
  ) {
    return this.orders.cancel(user, reference, req.ip);
  }

  @Post(':reference/resume-payment')
  @HttpCode(200)
  resumePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
  ) {
    return this.orders.resumePayment(user, reference);
  }

  @Post(':reference/confirm-received')
  @HttpCode(200)
  confirmReceived(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
    @Req() req: Request,
  ) {
    return this.orders.confirmReceived(user, reference, req.ip);
  }

  @Post(':reference/report-problem')
  @HttpCode(200)
  reportProblem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
    @Body() dto: ReportProblemDto,
    @Req() req: Request,
  ) {
    return this.orders.reportProblem(user, reference, dto.note, req.ip);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.orders.list(user);
  }

  @Get(':reference')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
  ) {
    return this.orders.findOne(user, reference);
  }
}
