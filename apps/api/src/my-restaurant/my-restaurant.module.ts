import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MenuController } from './menu.controller.js';
import { MenuService } from './menu.service.js';
import { MyRestaurantController } from './my-restaurant.controller.js';
import { MyRestaurantService } from './my-restaurant.service.js';
import { OrderingSettingsController } from './ordering-settings.controller.js';
import { OrderingSettingsService } from './ordering-settings.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [MyRestaurantController, MenuController, OrderingSettingsController],
  providers: [MyRestaurantService, MenuService, OrderingSettingsService],
})
export class MyRestaurantModule {}