import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService, type AuditMetadata } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { canTransition } from '../common/listing-status.js';
import { ListingStatus, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListAdminRestaurantsQuery } from './admin-restaurants.dto.js';

export const NOT_FOUND_MESSAGE = 'Restaurant not found';
export const OWN_RESTAURANT_MESSAGE = 'You cannot review your own restaurant.';
export const NOT_AVAILABLE_MESSAGE =
  'This action is not available for a restaurant in its current state.';
export const CHANGED_MESSAGE =
  'This restaurant was changed while we were saving. Please refresh and try again.';

const DEFAULT_PAGE_SIZE = 20;

// What an admin may see. The owner's contact details are included, but never a password hash.
const adminRestaurantSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  cuisines: true,
  phone: true,
  email: true,
  addressLine: true,
  city: true,
  postcode: true,
  status: true,
  rejectionReason: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
  owner: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
    },
  },
} as const;

interface Decision {
  // The one state this action may start from.
  from: ListingStatus;
  to: ListingStatus;
  action: string;
  // What the owner will see: the reason, or nothing.
  rejectionReason: string | null;
  grantOwnerRole: boolean;
}

@Injectable()
export class AdminRestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListAdminRestaurantsQuery) {
    const status = query.status ?? ListingStatus.PENDING_APPROVAL;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const where = { status };

    const [items, total] = await Promise.all([
      this.prisma.restaurant.findMany({
        where,
        select: adminRestaurantSelect,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.restaurant.count({ where }),
    ]);

    return { items, total, page, pageSize };
  }

  async get(id: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
      select: adminRestaurantSelect,
    });
    if (!restaurant) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return { restaurant };
  }

  approve(admin: AuthenticatedUser, id: string, ipAddress?: string) {
    return this.decide(admin, id, ipAddress, {
      from: ListingStatus.PENDING_APPROVAL,
      to: ListingStatus.APPROVED,
      action: 'restaurant.approved',
      rejectionReason: null,
      grantOwnerRole: true,
    });
  }

  reject(admin: AuthenticatedUser, id: string, reason: string, ipAddress?: string) {
    return this.decide(
      admin,
      id,
      ipAddress,
      {
        from: ListingStatus.PENDING_APPROVAL,
        to: ListingStatus.REJECTED,
        action: 'restaurant.rejected',
        rejectionReason: reason,
        grantOwnerRole: false,
      },
      reason,
    );
  }

  suspend(admin: AuthenticatedUser, id: string, reason: string, ipAddress?: string) {
    return this.decide(
      admin,
      id,
      ipAddress,
      {
        from: ListingStatus.APPROVED,
        to: ListingStatus.SUSPENDED,
        action: 'restaurant.suspended',
        rejectionReason: reason,
        grantOwnerRole: false,
      },
      reason,
    );
  }

  reinstate(admin: AuthenticatedUser, id: string, ipAddress?: string) {
    return this.decide(admin, id, ipAddress, {
      from: ListingStatus.SUSPENDED,
      to: ListingStatus.APPROVED,
      action: 'restaurant.reinstated',
      rejectionReason: null,
      grantOwnerRole: false,
    });
  }

  private async decide(
    admin: AuthenticatedUser,
    id: string,
    ipAddress: string | undefined,
    decision: Decision,
    reason?: string,
  ) {
    const current = await this.prisma.restaurant.findUnique({
      where: { id },
      select: { id: true, ownerId: true, status: true },
    });
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    if (current.ownerId === admin.id) {
      throw new ForbiddenException(OWN_RESTAURANT_MESSAGE);
    }
    // Each action starts from exactly one state, and must also be an allowed admin change.
    if (
      current.status !== decision.from ||
      !canTransition(current.status, decision.to, 'admin')
    ) {
      throw new ConflictException(NOT_AVAILABLE_MESSAGE);
    }

    const restaurant = await this.prisma.$transaction(async (tx) => {
      // The status is part of the condition, so a change made at the same moment
      // makes this write match nothing, and it can never overwrite that change.
      const result = await tx.restaurant.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: decision.to,
          reviewedAt: new Date(),
          rejectionReason: decision.rejectionReason,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException(CHANGED_MESSAGE);
      }

      if (decision.grantOwnerRole) {
        // "update: {}" means: if the owner already has the role, change nothing.
        await tx.userRole.upsert({
          where: {
            userId_role: { userId: current.ownerId, role: Role.RESTAURANT_OWNER },
          },
          create: { userId: current.ownerId, role: Role.RESTAURANT_OWNER },
          update: {},
        });
      }

      const metadata: AuditMetadata = {
        from: current.status,
        ownerId: current.ownerId,
      };
      if (reason) metadata.reason = reason;
      if (decision.grantOwnerRole) metadata.roleGranted = true;

      await this.audit.record(
        {
          actorId: admin.id,
          action: decision.action,
          targetType: 'restaurant',
          targetId: current.id,
          metadata,
          ipAddress,
        },
        tx,
      );

      return tx.restaurant.findUniqueOrThrow({
        where: { id: current.id },
        select: adminRestaurantSelect,
      });
    });

    return { restaurant };
  }
}