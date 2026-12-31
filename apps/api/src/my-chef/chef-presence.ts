import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

// The chef's browser says "still here" once a minute.
@Controller('me/chef/presence')
@UseGuards(SessionAuthGuard)
export class ChefPresenceController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @HttpCode(204)
  async seen(@CurrentUser() user: AuthenticatedUser) {
    await this.prisma.chefProfile.updateMany({
      where: { userId: user.id },
      data: { lastSeenAt: new Date() },
    });
  }
}
