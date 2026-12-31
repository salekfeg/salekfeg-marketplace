import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { CloudinaryClient } from '../images/cloudinary.client.js';
import { deletePhoto } from '../images/dish-image.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EDITABLE_STATUSES } from './my-chef.service.js';
import type { CreatePackageDto, UpdatePackageDto } from './package.dto.js';

export const MAX_PACKAGES = 10;

export const PACKAGES_NO_CHEF_MESSAGE =
  'You do not have a home chef profile yet.';
export const PACKAGES_PENDING_MESSAGE =
  'Your application is being reviewed, so your packages cannot be changed right now.';
export const PACKAGES_SUSPENDED_MESSAGE =
  'This profile is suspended. Please contact support.';
export const PACKAGE_NOT_FOUND_MESSAGE = 'Package not found';
export const PACKAGE_LIMIT_MESSAGE = `You can have at most ${MAX_PACKAGES} packages.`;
export const PACKAGE_NO_CHANGES_MESSAGE = 'Send at least one field to change.';

// What a chef may see about their own packages. The profile id is never sent.
const packageSelect = {
  id: true,
  name: true,
  description: true,
  indicativePriceInPence: true,
  isActive: true,
  imageUrl: true,
} as const;

const PACKAGE_FIELDS = [
  'name',
  'description',
  'indicativePriceInPence',
  'isActive',
] as const;

// Only the fields the chef actually sent.
function changedPackageFields(dto: UpdatePackageDto) {
  const data: Partial<Pick<UpdatePackageDto, (typeof PACKAGE_FIELDS)[number]>> =
    {};
  for (const key of PACKAGE_FIELDS) {
    const value = dto[key];
    if (value !== undefined) {
      (data as Record<string, unknown>)[key] = value;
    }
  }
  return data;
}

@Injectable()
export class ChefPackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cloudinary: CloudinaryClient,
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
      throw new NotFoundException(PACKAGES_NO_CHEF_MESSAGE);
    }
    return chef;
  }

  // Packages follow the same rule as the profile itself: editable while a draft, rejected or
  // approved, and locked while pending review or suspended. Drafts must be allowed, because a
  // chef needs packages before they can submit.
  private async editableProfileId(userId: string): Promise<string> {
    const chef = await this.ownProfile(userId);
    if (!EDITABLE_STATUSES.includes(chef.status)) {
      throw new ConflictException(
        chef.status === ListingStatus.PENDING_APPROVAL
          ? PACKAGES_PENDING_MESSAGE
          : PACKAGES_SUSPENDED_MESSAGE,
      );
    }
    return chef.id;
  }

  // The chef sees all of their packages, hidden ones included, in every status.
  async list(user: AuthenticatedUser) {
    const chef = await this.ownProfile(user.id);

    const packages = await this.prisma.chefPackage.findMany({
      where: { chefProfileId: chef.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: packageSelect,
    });

    return { packages };
  }

  async create(
    user: AuthenticatedUser,
    dto: CreatePackageDto,
    ipAddress?: string,
  ) {
    const chefProfileId = await this.editableProfileId(user.id);

    const existing = await this.prisma.chefPackage.count({
      where: { chefProfileId },
    });
    if (existing >= MAX_PACKAGES) {
      throw new ConflictException(PACKAGE_LIMIT_MESSAGE);
    }

    const chefPackage = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chefPackage.create({
        data: {
          chefProfileId,
          name: dto.name,
          description: dto.description ?? null,
          indicativePriceInPence: dto.indicativePriceInPence,
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        select: packageSelect,
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.package_created',
          targetType: 'chef_package',
          targetId: created.id,
          metadata: { chefProfileId },
          ipAddress,
        },
        tx,
      );
      return created;
    });

    return { chefPackage };
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdatePackageDto,
    ipAddress?: string,
  ) {
    const chefProfileId = await this.editableProfileId(user.id);

    const data = changedPackageFields(dto);
    const fields = Object.keys(data);
    if (fields.length === 0) {
      throw new BadRequestException(PACKAGE_NO_CHANGES_MESSAGE);
    }

    const chefPackage = await this.prisma.$transaction(async (tx) => {
      // The chef's profile is part of the condition, so another chef's package matches nothing.
      const result = await tx.chefPackage.updateMany({
        where: { id, chefProfileId },
        data,
      });
      if (result.count !== 1) {
        throw new NotFoundException(PACKAGE_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.package_updated',
          targetType: 'chef_package',
          targetId: id,
          // Field names only. The values are never logged.
          metadata: { chefProfileId, fields: fields.join(',') },
          ipAddress,
        },
        tx,
      );
      const updated = await tx.chefPackage.findFirst({
        where: { id, chefProfileId },
        select: packageSelect,
      });
      if (!updated) {
        throw new NotFoundException(PACKAGE_NOT_FOUND_MESSAGE);
      }
      return updated;
    });

    return { chefPackage };
  }

  async remove(user: AuthenticatedUser, id: string, ipAddress?: string) {
    const chefProfileId = await this.editableProfileId(user.id);

    const photo = await this.prisma.chefPackage.findFirst({
      where: { id, chefProfileId },
      select: { imageUrl: true },
    });

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.chefPackage.deleteMany({
        where: { id, chefProfileId },
      });
      if (result.count !== 1) {
        throw new NotFoundException(PACKAGE_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.package_deleted',
          targetType: 'chef_package',
          targetId: id,
          metadata: { chefProfileId },
          ipAddress,
        },
        tx,
      );
    });
    // Only after the row is really gone.
    await deletePhoto(this.cloudinary, photo?.imageUrl);

    return { message: 'Package deleted' };
  }
}