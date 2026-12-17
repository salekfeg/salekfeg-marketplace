import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import {
  BookingsController,
  ChefBookingsController,
} from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [BookingsController, ChefBookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
