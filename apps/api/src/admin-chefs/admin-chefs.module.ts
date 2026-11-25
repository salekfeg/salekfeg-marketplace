import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminChefsController } from './admin-chefs.controller.js';
import { AdminChefsService } from './admin-chefs.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [AdminChefsController],
  providers: [AdminChefsService],
})
export class AdminChefsModule {}