import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { validateOpeningPeriods, type OpeningPeriod } from '../orders/opening-hours.js';
import {
  checkOrderingSettings,
  type OrderingSettings,
} from '../orders/ordering-rules.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { OpeningPeriodDto, OrderingSettingsDto } from './ordering.dto.js';

export const ORDERING_NO_RESTAURANT_MESSAGE = 'You do not have a restaurant yet.';
export const ORDERING_NOT_APPROVED_MESSAGE =
  'Your restaurant must be approved before you can change its ordering settings.';
export const ORDERING_NO_CHANGES_MESSAGE = 'Send at least one field to change.';
export const ORDERING_CHANGED_MESSAGE =
  'Your restaurant was changed while we were saving. Please refresh and try again.';

const orderingSelect = {
  acceptsCollection: true,
  acceptsDelivery: true,
  deliveryFeeInPence: true,
  minimumOrderInPence: true,
  deliveryPostcodeAreas: true,
  prepTimeMinutes: true,
  ordersPaused: true,
} as const;

const ORDERING_FIELDS = [
  'acceptsCollection',
  'acceptsDelivery',
  'deliveryFeeInPence',
  'minimumOrderInPence',
  'deliveryPostcodeAreas',
  'prepTimeMinutes',
  'ordersPaused',
] as const;

// Only the fields the owner actually sent.
function changedOrderingFields(dto: OrderingSettingsDto): Partial<OrderingSettings> {
  const data: Record<string, unknown> = {};
  for (const key of ORDERING_FIELDS) {
    const value = dto[key];
    if (value !== undefined) data[key] = value;
  }
  return data as Partial<OrderingSettings>;
}

function orderingOf(row: OrderingSettings): OrderingSettings {
  return {
    acceptsCollection: row.acceptsCollection,
    acceptsDelivery: row.acceptsDelivery,
    deliveryFeeInPence: row.deliveryFeeInPence,
    minimumOrderInPence: row.minimumOrderInPence,
    deliveryPostcodeAreas: row.deliveryPostcodeAreas ?? [],
    prepTimeMinutes: row.prepTimeMinutes,
    ordersPaused: row.ordersPaused,
  };
}

@Injectable()
export class OrderingSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // The restaurant always comes from the session, never from the request.
  private async approvedRestaurant(userId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true, ...orderingSelect },
    });
    if (!restaurant) {
      throw new NotFoundException(ORDERING_NO_RESTAURANT_MESSAGE);
    }
    if (restaurant.status !== ListingStatus.APPROVED) {
      throw new ConflictException(ORDERING_NOT_APPROVED_MESSAGE);
    }
    return restaurant;
  }

  async getSettings(user: AuthenticatedUser) {
    const restaurant = await this.approvedRestaurant(user.id);
    return { ordering: orderingOf(restaurant) };
  }

  async updateSettings(
    user: AuthenticatedUser,
    dto: OrderingSettingsDto,
    ipAddress?: string,
  ) {
    const current = await this.approvedRestaurant(user.id);

    const changes = changedOrderingFields(dto);
    const fields = Object.keys(changes);
    if (fields.length === 0) {
      throw new BadRequestException(ORDERING_NO_CHANGES_MESSAGE);
    }

    // The settings must make sense AFTER the change, not just in the request on its own.
    const problems = checkOrderingSettings({ ...orderingOf(current), ...changes });
    if (problems.length > 0) {
      throw new BadRequestException(problems);
    }

    const ordering = await this.prisma.$transaction(async (tx) => {
      // The status is part of the condition, so a change made at the same moment
      // (for example a suspension) makes this write match nothing.
      const result = await tx.restaurant.updateMany({
        where: { id: current.id, ownerId: user.id, status: ListingStatus.APPROVED },
        data: changes,
      });
      if (result.count !== 1) {
        throw new ConflictException(ORDERING_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.ordering_updated',
          targetType: 'restaurant',
          targetId: current.id,
          // Field names only. The values are never logged.
          metadata: { fields: fields.join(',') },
          ipAddress,
        },
        tx,
      );

      return tx.restaurant.findUniqueOrThrow({
        where: { id: current.id },
        select: orderingSelect,
      });
    });

    return { ordering: orderingOf(ordering) };
  }

  async getOpeningHours(user: AuthenticatedUser) {
    const restaurant = await this.approvedRestaurant(user.id);

    const periods = await this.prisma.restaurantOpeningHours.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: [{ weekday: 'asc' }, { opensAtMinute: 'asc' }],
      select: { weekday: true, opensAtMinute: true, closesAtMinute: true },
    });
    return { periods };
  }

  // Replaces the whole week. The old periods are removed and the new ones added in one transaction,
  // so the week is never half old and half new.
  async replaceOpeningHours(
    user: AuthenticatedUser,
    periods: readonly OpeningPeriodDto[],
    ipAddress?: string,
  ) {
    const restaurant = await this.approvedRestaurant(user.id);

    const clean: OpeningPeriod[] = periods
      .map((period) => ({
        weekday: period.weekday,
        opensAtMinute: period.opensAtMinute,
        closesAtMinute: period.closesAtMinute,
      }))
      .sort((a, b) => a.weekday - b.weekday || a.opensAtMinute - b.opensAtMinute);

    const problems = validateOpeningPeriods(clean);
    if (problems.length > 0) {
      throw new BadRequestException(problems);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.restaurantOpeningHours.deleteMany({
        where: { restaurantId: restaurant.id },
      });
      if (clean.length > 0) {
        await tx.restaurantOpeningHours.createMany({
          data: clean.map((period) => ({ restaurantId: restaurant.id, ...period })),
        });
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.opening_hours_updated',
          targetType: 'restaurant',
          targetId: restaurant.id,
          // How many periods, never the times themselves.
          metadata: { periods: clean.length },
          ipAddress,
        },
        tx,
      );
    });

    return { periods: clean };
  }
}