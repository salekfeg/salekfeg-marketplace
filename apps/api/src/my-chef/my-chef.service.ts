import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { canTransition } from '../common/listing-status.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { slugify } from '../my-restaurant/restaurant-rules.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ChefDetailsDto } from './chef-details.dto.js';
import { missingForChefSubmission } from './chef-rules.js';

export const CHEF_ALREADY_EXISTS_MESSAGE =
  'You already have a home chef application.';
export const NO_CHEF_MESSAGE =
  'You have not started a home chef application yet.';
export const CHEF_PENDING_EDIT_MESSAGE =
  'Your application is being reviewed, so it cannot be edited right now.';
export const CHEF_SUSPENDED_MESSAGE =
  'This profile is suspended. Please contact support.';
export const CHEF_CANNOT_SUBMIT_MESSAGE =
  'This application cannot be submitted in its current state.';
export const CHEF_CHANGED_MESSAGE =
  'Your profile was changed while we were saving. Please refresh and try again.';
export const CHEF_NO_CHANGES_MESSAGE = 'Send at least one field to change.';
export const CHEF_NAME_REQUIRED_MESSAGE =
  'Add a display name to start your application.';
export const CHEF_SLUG_FAILED_MESSAGE =
  'We could not create a web address for this name. Please try a slightly different name.';

// What a chef may see about their own profile. The user id is never sent.
const ownChefSelect = {
  id: true,
  displayName: true,
  slug: true,
  bio: true,
  yearsOfExperience: true,
  specialities: true,
  cuisines: true,
  serviceAreas: true,
  photoUrl: true,
  availableWeekdays: true,
  minimumNoticeDays: true,
  foodSafetyDeclaredAt: true,
  status: true,
  rejectionReason: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

// A chef may edit in these states. While pending review or suspended, editing is refused.
export const EDITABLE_STATUSES: ListingStatus[] = [
  ListingStatus.DRAFT,
  ListingStatus.REJECTED,
  ListingStatus.APPROVED,
];

const EDITABLE_FIELDS = [
  'displayName',
  'bio',
  'yearsOfExperience',
  'specialities',
  'cuisines',
  'serviceAreas',
  'availableWeekdays',
  'minimumNoticeDays',
] as const;

// Only the fields the chef actually sent.
function changedFields(dto: ChefDetailsDto) {
  const data: Partial<Pick<ChefDetailsDto, (typeof EDITABLE_FIELDS)[number]>> =
    {};
  for (const key of EDITABLE_FIELDS) {
    const value = dto[key];
    if (value !== undefined) {
      (data as Record<string, unknown>)[key] = value;
    }
  }
  return data;
}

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
export class MyChefService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getOwn(userId: string) {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select: ownChefSelect,
    });
    return { chef };
  }

  async create(
    user: AuthenticatedUser,
    dto: ChefDetailsDto,
    ipAddress?: string,
  ) {
    const displayName = dto.displayName;
    if (!displayName) {
      throw new BadRequestException(CHEF_NAME_REQUIRED_MESSAGE);
    }

    const existing = await this.prisma.chefProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(CHEF_ALREADY_EXISTS_MESSAGE);
    }

    const base = slugify(displayName, 'chef');

    for (let attempt = 0; attempt < 5; attempt++) {
      const slug =
        attempt === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`;

      try {
        const chef = await this.prisma.$transaction(async (tx) => {
          const created = await tx.chefProfile.create({
            data: {
              userId: user.id,
              displayName,
              slug,
              bio: dto.bio ?? null,
              yearsOfExperience: dto.yearsOfExperience ?? null,
              specialities: dto.specialities ?? [],
              cuisines: dto.cuisines ?? [],
              serviceAreas: dto.serviceAreas ?? [],
              availableWeekdays: dto.availableWeekdays ?? [],
              ...(dto.minimumNoticeDays !== undefined
                ? { minimumNoticeDays: dto.minimumNoticeDays }
                : {}),
            },
            select: ownChefSelect,
          });

          await this.audit.record(
            {
              actorId: user.id,
              action: 'chef.created',
              targetType: 'chef_profile',
              targetId: created.id,
              ipAddress,
            },
            tx,
          );

          return created;
        });
        return { chef };
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        // Either another chef took this web address, or this same user created a profile at the
        // same moment. Check which, without relying on error details.
        const nowExists = await this.prisma.chefProfile.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });
        if (nowExists) {
          throw new ConflictException(CHEF_ALREADY_EXISTS_MESSAGE);
        }
      }
    }

    throw new ConflictException(CHEF_SLUG_FAILED_MESSAGE);
  }

  async update(
    user: AuthenticatedUser,
    dto: ChefDetailsDto,
    ipAddress?: string,
  ) {
    const current = await this.prisma.chefProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, status: true },
    });
    if (!current) {
      throw new NotFoundException(NO_CHEF_MESSAGE);
    }
    if (!EDITABLE_STATUSES.includes(current.status)) {
      throw new ConflictException(
        current.status === ListingStatus.PENDING_APPROVAL
          ? CHEF_PENDING_EDIT_MESSAGE
          : CHEF_SUSPENDED_MESSAGE,
      );
    }

    const data = changedFields(dto);
    const fields = Object.keys(data);
    if (fields.length === 0) {
      throw new BadRequestException(CHEF_NO_CHANGES_MESSAGE);
    }

    const chef = await this.prisma.$transaction(async (tx) => {
      // The status is part of the condition, so a change made at the same moment
      // (for example an admin's decision) makes this write match nothing.
      const result = await tx.chefProfile.updateMany({
        where: { id: current.id, userId: user.id, status: current.status },
        data,
      });
      if (result.count !== 1) {
        throw new ConflictException(CHEF_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.updated',
          targetType: 'chef_profile',
          targetId: current.id,
          // Field names only. The values are never logged.
          metadata: { fields: fields.join(',') },
          ipAddress,
        },
        tx,
      );

      return tx.chefProfile.findUniqueOrThrow({
        where: { id: current.id },
        select: ownChefSelect,
      });
    });

    return { chef };
  }

  // The food safety declaration itself is checked before this runs (SubmitChefDto).
  async submit(user: AuthenticatedUser, ipAddress?: string) {
    const current = await this.prisma.chefProfile.findUnique({
      where: { userId: user.id },
      select: ownChefSelect,
    });
    if (!current) {
      throw new NotFoundException(NO_CHEF_MESSAGE);
    }
    if (
      !canTransition(current.status, ListingStatus.PENDING_APPROVAL, 'owner')
    ) {
      throw new ConflictException(CHEF_CANNOT_SUBMIT_MESSAGE);
    }

    // Hidden packages do not count: customers must be able to see at least one.
    const activePackageCount = await this.prisma.chefPackage.count({
      where: { chefProfileId: current.id, isActive: true },
    });
    const missing = missingForChefSubmission({ ...current, activePackageCount });

    if (missing.length > 0) {
      throw new BadRequestException(missing);
    }

    const chef = await this.prisma.$transaction(async (tx) => {
      const result = await tx.chefProfile.updateMany({
        where: { id: current.id, userId: user.id, status: current.status },
        data: {
          status: ListingStatus.PENDING_APPROVAL,
          submittedAt: new Date(),
          reviewedAt: null,
          rejectionReason: null,
          // Every submission records a fresh declaration.
          foodSafetyDeclaredAt: new Date(),
        },
      });
      if (result.count !== 1) {
        throw new ConflictException(CHEF_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.submitted',
          targetType: 'chef_profile',
          targetId: current.id,
          metadata: { from: current.status },
          ipAddress,
        },
        tx,
      );

      return tx.chefProfile.findUniqueOrThrow({
        where: { id: current.id },
        select: ownChefSelect,
      });
    });

    return { chef };
  }
}