import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MenuController } from './menu.controller.js';
import { MenuService } from './menu.service.js';
import { MyRestaurantController } from './my-restaurant.controller.js';
import { MyRestaurantService } from './my-restaurant.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [MyRestaurantController, MenuController],
  providers: [MyRestaurantService, MenuService],
})
export class MyRestaurantModule {}