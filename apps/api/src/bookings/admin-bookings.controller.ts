import { Controller, Get, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { BookingsService } from './bookings.service.js';

// Read only for now. Administrators see everything in full.
@Controller('admin/bookings')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list() {
    return this.bookings.listAll();
  }
}
