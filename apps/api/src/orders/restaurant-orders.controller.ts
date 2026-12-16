import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  RestaurantMoveDto,
  RestaurantOrdersQueryDto,
} from './restaurant-orders.dto.js';
import { RestaurantOrdersService } from './restaurant-orders.service.js';

// No restaurant id in any URL: it always comes from the session.
@Controller('me/restaurant/orders')
@UseGuards(SessionAuthGuard)
export class RestaurantOrdersController {
  constructor(private readonly orders: RestaurantOrdersService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: RestaurantOrdersQueryDto,
  ) {
    return this.orders.list(user, query.view);
  }

  @Get(':reference')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
  ) {
    return this.orders.findOne(user, reference);
  }

  @Post(':reference/status')
  move(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
    @Body() dto: RestaurantMoveDto,
    @Req() req: Request,
  ) {
    return this.orders.move(user, reference, dto, req.ip);
  }
}
