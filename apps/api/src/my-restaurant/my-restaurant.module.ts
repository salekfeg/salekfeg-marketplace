import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MyRestaurantController } from './my-restaurant.controller.js';
import { MyRestaurantService } from './my-restaurant.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [MyRestaurantController],
  providers: [MyRestaurantService],
})
export class MyRestaurantModule {}