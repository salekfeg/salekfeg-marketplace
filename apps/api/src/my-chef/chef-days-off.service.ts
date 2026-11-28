import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  addDays,
  fromDateColumn,
  isValidCalendarDate,
  todayInLondon,
  toDateColumn,
} from '../common/dates.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EDITABLE_STATUSES } from './my-chef.service.js';

export const MAX_UPCOMING_DAYS_OFF = 100;
export const MAX_DAYS_AHEAD = 365;

export const DAY_OFF_NO_CHEF_MESSAGE = 'You do not have a home chef profile yet.';
export const DAY_OFF_PENDING_MESSAGE =
  'Your application is being reviewed, so your days off cannot be changed right now.';
export const DAY_OFF_SUSPENDED_MESSAGE =
  'This profile is suspended. Please contact support.';
export const DAY_OFF_NOT_REAL_MESSAGE = 'Enter a real date, like 2026-12-25.';
export const DAY_OFF_PAST_MESSAGE = 'You cannot block a day in the past.';
export const DAY_OFF_TOO_FAR_MESSAGE =
  'You can only block days up to a year ahead.';
export const DAY_OFF_DUPLICATE_MESSAGE = 'That day is already blocked.';
export const DAY_OFF_LIMIT_MESSAGE = `You can block at most ${MAX_UPCOMING_DAYS_OFF} upcoming days.`;
export const DAY_OFF_NOT_FOUND_MESSAGE = 'That day is not blocked.';

// Prisma reports a duplicate value in a unique column with the code P2002.
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class ChefDaysOffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // The profile always comes from the session, never from the request.
  private async ownProfile(
    userId: string,
  ): Promise<{ id: string; status: ListingStatus }> {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!chef) {
      throw new NotFoundException(DAY_OFF_NO_CHEF_MESSAGE);
    }
    return chef;
  }

  // Days off follow the same rule as packages: editable while a draft, rejected or approved,
  // and locked while pending review or suspended.
  private async editableProfileId(userId: string): Promise<string> {
    const chef = await this.ownProfile(userId);
    if (!EDITABLE_STATUSES.includes(chef.status)) {
      throw new ConflictException(
        chef.status === ListingStatus.PENDING_APPROVAL
          ? DAY_OFF_PENDING_MESSAGE
          : DAY_OFF_SUSPENDED_MESSAGE,
      );
    }
    return chef.id;
  }

  // Upcoming days off only, earliest first. Past days no longer matter.
  async list(user: AuthenticatedUser) {
    const chef = await this.ownProfile(user.id);

    const rows = await this.prisma.chefBlockedDate.findMany({
      where: {
        chefProfileId: chef.id,
        date: { gte: toDateColumn(todayInLondon()) },
      },
      orderBy: { date: 'asc' },
      select: { date: true },
    });

    return { dates: rows.map((row) => fromDateColumn(row.date)) };
  }

  async add(user: AuthenticatedUser, date: string, ipAddress?: string) {
    const chefProfileId = await this.editableProfileId(user.id);

    if (!isValidCalendarDate(date)) {
      throw new BadRequestException(DAY_OFF_NOT_REAL_MESSAGE);
    }
    const today = todayInLondon();
    // ISO dates sort correctly as plain text, so comparing them as text is safe.
    if (date < today) {
      throw new BadRequestException(DAY_OFF_PAST_MESSAGE);
    }
    if (date > addDays(today, MAX_DAYS_AHEAD)) {
      throw new BadRequestException(DAY_OFF_TOO_FAR_MESSAGE);
    }

    const upcoming = await this.prisma.chefBlockedDate.count({
      where: { chefProfileId, date: { gte: toDateColumn(today) } },
    });
    if (upcoming >= MAX_UPCOMING_DAYS_OFF) {
      throw new ConflictException(DAY_OFF_LIMIT_MESSAGE);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.chefBlockedDate.create({
          data: { chefProfileId, date: toDateColumn(date) },
          select: { id: true },
        });
        await this.audit.record(
          {
            actorId: user.id,
            action: 'chef.day_off_added',
            targetType: 'chef_blocked_date',
            targetId: created.id,
            // The date itself is not logged.
            metadata: { chefProfileId },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(DAY_OFF_DUPLICATE_MESSAGE);
      }
      throw error;
    }

    return { date };
  }

  async remove(user: AuthenticatedUser, date: string, ipAddress?: string) {
    const chefProfileId = await this.editableProfileId(user.id);

    if (!isValidCalendarDate(date)) {
      throw new BadRequestException(DAY_OFF_NOT_REAL_MESSAGE);
    }

    await this.prisma.$transaction(async (tx) => {
      // The chef's profile is part of the condition, so another chef's day matches nothing.
      const result = await tx.chefBlockedDate.deleteMany({
        where: { chefProfileId, date: toDateColumn(date) },
      });
      if (result.count !== 1) {
        throw new NotFoundException(DAY_OFF_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.day_off_removed',
          targetType: 'chef_profile',
          targetId: chefProfileId,
          metadata: { chefProfileId },
          ipAddress,
        },
        tx,
      );
    });

    return { message: 'Day off removed' };
  }
}