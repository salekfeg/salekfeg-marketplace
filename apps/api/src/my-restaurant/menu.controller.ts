import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { CategoryDto, CreateItemDto, UpdateItemDto } from './menu.dto.js';
import { SetAllergensDto } from './allergens.dto.js';
import { MenuService } from './menu.service.js';

// At most 120 menu changes per hour from one IP address.
const WRITE_LIMIT = { default: { limit: 120, ttl: 60 * 60 * 1000 } };

// Everything here is about the logged-in user's OWN restaurant. There is no restaurant id in any URL:
// it always comes from the session, so nobody can reach another restaurant's menu.
@Controller('me/restaurant/menu')
@UseGuards(SessionAuthGuard)
export class MenuController {
  constructor(private readonly menu: MenuService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.menu.getMenu(user);
  }

  @Throttle(WRITE_LIMIT)
  @Post('categories')
  createCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CategoryDto,
    @Req() req: Request,
  ) {
    return this.menu.createCategory(user, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Patch('categories/:id')
  renameCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CategoryDto,
    @Req() req: Request,
  ) {
    return this.menu.renameCategory(user, id, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Delete('categories/:id')
  deleteCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.menu.deleteCategory(user, id, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Post('items')
  createItem(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateItemDto,
    @Req() req: Request,
  ) {
    return this.menu.createItem(user, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Patch('items/:id')
  updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateItemDto,
    @Req() req: Request,
  ) {
    return this.menu.updateItem(user, id, dto, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Delete('items/:id')
  deleteItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.menu.deleteItem(user, id, req.ip);
  }

  @Throttle(WRITE_LIMIT)
  @Put('items/:id/allergens')
  setAllergens(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetAllergensDto,
    @Req() req: Request,
  ) {
    return this.menu.setItemAllergens(user, id, dto.allergens, req.ip);
  }
}