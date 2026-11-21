import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminRestaurantsController } from './admin-restaurants.controller.js';
import { AdminRestaurantsService } from './admin-restaurants.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [AdminRestaurantsController],
  providers: [AdminRestaurantsService],
})
export class AdminRestaurantsModule {}