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
import { PrismaService } from '../prisma/prisma.service.js';
import type { RestaurantDetailsDto } from './restaurant-details.dto.js';
import { missingForSubmission, slugify } from './restaurant-rules.js';

export const ALREADY_EXISTS_MESSAGE =
  'You already have a restaurant application.';
export const NO_RESTAURANT_MESSAGE =
  'You have not started a restaurant application yet.';
export const PENDING_EDIT_MESSAGE =
  'Your application is being reviewed, so it cannot be edited right now.';
export const SUSPENDED_MESSAGE =
  'This restaurant is suspended. Please contact support.';
export const CANNOT_SUBMIT_MESSAGE =
  'This application cannot be submitted in its current state.';
export const CHANGED_MESSAGE =
  'Your restaurant was changed while we were saving. Please refresh and try again.';
export const NO_CHANGES_MESSAGE = 'Send at least one field to change.';
export const NAME_REQUIRED_MESSAGE = 'Add a name to start your application.';
export const SLUG_FAILED_MESSAGE =
  'We could not create a web address for this name. Please try a slightly different name.';

// What an owner may see about their own restaurant. The owner id is never sent.
const ownRestaurantSelect = {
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
  imageUrl: true,
  status: true,
  rejectionReason: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

// An owner may edit in these states. While pending review or suspended, editing is refused.
const EDITABLE_STATUSES: ListingStatus[] = [
  ListingStatus.DRAFT,
  ListingStatus.REJECTED,
  ListingStatus.APPROVED,
];

const EDITABLE_FIELDS = [
  'name',
  'description',
  'cuisines',
  'phone',
  'email',
  'addressLine',
  'city',
  'postcode',
] as const;

// Only the fields the owner actually sent.
function changedFields(dto: RestaurantDetailsDto) {
  const data: Partial<Pick<RestaurantDetailsDto, (typeof EDITABLE_FIELDS)[number]>> =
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
export class MyRestaurantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getOwn(userId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select: ownRestaurantSelect,
    });
    return { restaurant };
  }

  async create(
    user: AuthenticatedUser,
    dto: RestaurantDetailsDto,
    ipAddress?: string,
  ) {
    const name = dto.name;
    if (!name) {
      throw new BadRequestException(NAME_REQUIRED_MESSAGE);
    }

    const existing = await this.prisma.restaurant.findUnique({
      where: { ownerId: user.id },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(ALREADY_EXISTS_MESSAGE);
    }

    const base = slugify(name);

    for (let attempt = 0; attempt < 5; attempt++) {
      const slug =
        attempt === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`;

      try {
        const restaurant = await this.prisma.$transaction(async (tx) => {
          const created = await tx.restaurant.create({
            data: {
              ownerId: user.id,
              name,
              slug,
              description: dto.description ?? null,
              cuisines: dto.cuisines ?? [],
              phone: dto.phone ?? null,
              email: dto.email ?? null,
              addressLine: dto.addressLine ?? null,
              city: dto.city ?? null,
              postcode: dto.postcode ?? null,
            },
            select: ownRestaurantSelect,
          });

          await this.audit.record(
            {
              actorId: user.id,
              action: 'restaurant.created',
              targetType: 'restaurant',
              targetId: created.id,
              ipAddress,
            },
            tx,
          );

          return created;
        });
        return { restaurant };
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        // Either another restaurant took this web address, or this same owner created
        // one at the same moment. Check which, without relying on error details.
        const nowExists = await this.prisma.restaurant.findUnique({
          where: { ownerId: user.id },
          select: { id: true },
        });
        if (nowExists) {
          throw new ConflictException(ALREADY_EXISTS_MESSAGE);
        }
      }
    }

    throw new ConflictException(SLUG_FAILED_MESSAGE);
  }

  async update(
    user: AuthenticatedUser,
    dto: RestaurantDetailsDto,
    ipAddress?: string,
  ) {
    const current = await this.prisma.restaurant.findUnique({
      where: { ownerId: user.id },
      select: { id: true, status: true },
    });
    if (!current) {
      throw new NotFoundException(NO_RESTAURANT_MESSAGE);
    }
    if (!EDITABLE_STATUSES.includes(current.status)) {
      throw new ConflictException(
        current.status === ListingStatus.PENDING_APPROVAL
          ? PENDING_EDIT_MESSAGE
          : SUSPENDED_MESSAGE,
      );
    }

    const data = changedFields(dto);
    const fields = Object.keys(data);
    if (fields.length === 0) {
      throw new BadRequestException(NO_CHANGES_MESSAGE);
    }

    const restaurant = await this.prisma.$transaction(async (tx) => {
      // The status is part of the condition, so a change made at the same moment
      // (for example an admin's decision) makes this write match nothing.
      const result = await tx.restaurant.updateMany({
        where: { id: current.id, ownerId: user.id, status: current.status },
        data,
      });
      if (result.count !== 1) {
        throw new ConflictException(CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.updated',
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
        select: ownRestaurantSelect,
      });
    });

    return { restaurant };
  }

  async submit(user: AuthenticatedUser, ipAddress?: string) {
    const current = await this.prisma.restaurant.findUnique({
      where: { ownerId: user.id },
      select: ownRestaurantSelect,
    });
    if (!current) {
      throw new NotFoundException(NO_RESTAURANT_MESSAGE);
    }
    if (
      !canTransition(current.status, ListingStatus.PENDING_APPROVAL, 'owner')
    ) {
      throw new ConflictException(CANNOT_SUBMIT_MESSAGE);
    }

    const missing = missingForSubmission(current);
    if (missing.length > 0) {
      throw new BadRequestException(missing);
    }

    const restaurant = await this.prisma.$transaction(async (tx) => {
      const result = await tx.restaurant.updateMany({
        where: { id: current.id, ownerId: user.id, status: current.status },
        data: {
          status: ListingStatus.PENDING_APPROVAL,
          submittedAt: new Date(),
          reviewedAt: null,
          rejectionReason: null,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException(CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.submitted',
          targetType: 'restaurant',
          targetId: current.id,
          metadata: { from: current.status },
          ipAddress,
        },
        tx,
      );

      return tx.restaurant.findUniqueOrThrow({
        where: { id: current.id },
        select: ownRestaurantSelect,
      });
    });

    return { restaurant };
  }
}