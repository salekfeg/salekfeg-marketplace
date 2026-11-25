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
import type { ListAdminChefsQuery } from './admin-chefs.dto.js';

export const CHEF_NOT_FOUND_MESSAGE = 'Home chef not found';
export const OWN_CHEF_PROFILE_MESSAGE = 'You cannot review your own profile.';
export const CHEF_ACTION_NOT_AVAILABLE_MESSAGE =
  'This action is not available for a profile in its current state.';
export const CHEF_REVIEW_CHANGED_MESSAGE =
  'This profile was changed while we were saving. Please refresh and try again.';

const DEFAULT_PAGE_SIZE = 20;

// What an admin may see. The chef's contact details are included, but never a password hash.
const adminChefSelect = {
  id: true,
  displayName: true,
  slug: true,
  bio: true,
  yearsOfExperience: true,
  specialities: true,
  cuisines: true,
  serviceAreas: true,
  availableWeekdays: true,
  minimumNoticeDays: true,
  foodSafetyDeclaredAt: true,
  status: true,
  rejectionReason: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
  user: {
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
  // What the chef will see: the reason, or nothing.
  rejectionReason: string | null;
  grantChefRole: boolean;
}

@Injectable()
export class AdminChefsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListAdminChefsQuery) {
    const status = query.status ?? ListingStatus.PENDING_APPROVAL;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const where = { status };

    const [items, total] = await Promise.all([
      this.prisma.chefProfile.findMany({
        where,
        select: adminChefSelect,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.chefProfile.count({ where }),
    ]);

    return { items, total, page, pageSize };
  }

  async get(id: string) {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { id },
      select: adminChefSelect,
    });
    if (!chef) {
      throw new NotFoundException(CHEF_NOT_FOUND_MESSAGE);
    }
    return { chef };
  }

  approve(admin: AuthenticatedUser, id: string, ipAddress?: string) {
    return this.decide(admin, id, ipAddress, {
      from: ListingStatus.PENDING_APPROVAL,
      to: ListingStatus.APPROVED,
      action: 'chef.approved',
      rejectionReason: null,
      grantChefRole: true,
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
        action: 'chef.rejected',
        rejectionReason: reason,
        grantChefRole: false,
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
        action: 'chef.suspended',
        rejectionReason: reason,
        grantChefRole: false,
      },
      reason,
    );
  }

  reinstate(admin: AuthenticatedUser, id: string, ipAddress?: string) {
    return this.decide(admin, id, ipAddress, {
      from: ListingStatus.SUSPENDED,
      to: ListingStatus.APPROVED,
      action: 'chef.reinstated',
      rejectionReason: null,
      grantChefRole: false,
    });
  }

  private async decide(
    admin: AuthenticatedUser,
    id: string,
    ipAddress: string | undefined,
    decision: Decision,
    reason?: string,
  ) {
    const current = await this.prisma.chefProfile.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true },
    });
    if (!current) {
      throw new NotFoundException(CHEF_NOT_FOUND_MESSAGE);
    }
    if (current.userId === admin.id) {
      throw new ForbiddenException(OWN_CHEF_PROFILE_MESSAGE);
    }
    // Each action starts from exactly one state, and must also be an allowed admin change.
    if (
      current.status !== decision.from ||
      !canTransition(current.status, decision.to, 'admin')
    ) {
      throw new ConflictException(CHEF_ACTION_NOT_AVAILABLE_MESSAGE);
    }

    const chef = await this.prisma.$transaction(async (tx) => {
      // The status is part of the condition, so a change made at the same moment
      // makes this write match nothing, and it can never overwrite that change.
      const result = await tx.chefProfile.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: decision.to,
          reviewedAt: new Date(),
          rejectionReason: decision.rejectionReason,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException(CHEF_REVIEW_CHANGED_MESSAGE);
      }

      if (decision.grantChefRole) {
        // "update: {}" means: if the chef already has the role, change nothing.
        await tx.userRole.upsert({
          where: {
            userId_role: { userId: current.userId, role: Role.HOME_CHEF },
          },
          create: { userId: current.userId, role: Role.HOME_CHEF },
          update: {},
        });
      }

      const metadata: AuditMetadata = {
        from: current.status,
        userId: current.userId,
      };
      if (reason) metadata.reason = reason;
      if (decision.grantChefRole) metadata.roleGranted = true;

      await this.audit.record(
        {
          actorId: admin.id,
          action: decision.action,
          targetType: 'chef_profile',
          targetId: current.id,
          metadata,
          ipAddress,
        },
        tx,
      );

      return tx.chefProfile.findUniqueOrThrow({
        where: { id: current.id },
        select: adminChefSelect,
      });
    });

    return { chef };
  }
}