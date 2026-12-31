import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { normaliseAllergens } from '../common/allergens.js';
import { CloudinaryClient } from '../images/cloudinary.client.js';
import { deletePhoto } from '../images/dish-image.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CategoryDto, CreateItemDto, UpdateItemDto } from './menu.dto.js';

export const MAX_CATEGORIES = 20;
export const MAX_ITEMS = 200;

export const MENU_NO_RESTAURANT_MESSAGE = 'You do not have a restaurant yet.';
export const MENU_NOT_APPROVED_MESSAGE =
  'Your restaurant must be approved before you can manage its menu.';
export const CATEGORY_NOT_FOUND_MESSAGE = 'Category not found';
export const ITEM_NOT_FOUND_MESSAGE = 'Dish not found';
export const DUPLICATE_CATEGORY_MESSAGE =
  'You already have a category with this name.';
export const CATEGORY_HAS_ITEMS_MESSAGE =
  'This category still has dishes. Move or delete them first.';
export const CATEGORY_LIMIT_MESSAGE = `You can have at most ${MAX_CATEGORIES} categories.`;
export const ITEM_LIMIT_MESSAGE = `You can have at most ${MAX_ITEMS} dishes.`;
export const NO_CHANGES_MESSAGE = 'Send at least one field to change.';

const categorySelect = { id: true, name: true } as const;

const itemSelect = {
  imageUrl: true,
  id: true,
  categoryId: true,
  name: true,
  description: true,
  priceInPence: true,
  availability: true,
  allergens: true,
  allergensConfirmedAt: true,
} as const;

const ITEM_FIELDS = [
  'name',
  'description',
  'categoryId',
  'priceInPence',
  'availability',
] as const;

// Only the fields the owner actually sent.
function changedItemFields(dto: UpdateItemDto) {
  const data: Partial<Pick<UpdateItemDto, (typeof ITEM_FIELDS)[number]>> = {};
  for (const key of ITEM_FIELDS) {
    const value = dto[key];
    if (value !== undefined) {
      (data as Record<string, unknown>)[key] = value;
    }
  }
  return data;
}

// Prisma reports a duplicate value with P2002 and a blocked delete with P2003.
function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

@Injectable()
export class MenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The restaurant always comes from the session, never from the request.
  private async approvedRestaurantId(userId: string): Promise<string> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true },
    });
    if (!restaurant) {
      throw new NotFoundException(MENU_NO_RESTAURANT_MESSAGE);
    }
    if (restaurant.status !== ListingStatus.APPROVED) {
      throw new ConflictException(MENU_NOT_APPROVED_MESSAGE);
    }
    return restaurant.id;
  }

  // The owner's whole menu, including hidden dishes and empty categories.
  async getMenu(user: AuthenticatedUser) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    const categories = await this.prisma.menuCategory.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        items: {
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: itemSelect,
        },
      },
    });

    return { categories };
  }

  async createCategory(
    user: AuthenticatedUser,
    dto: CategoryDto,
    ipAddress?: string,
  ) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    const existing = await this.prisma.menuCategory.count({
      where: { restaurantId },
    });
    if (existing >= MAX_CATEGORIES) {
      throw new ConflictException(CATEGORY_LIMIT_MESSAGE);
    }

    try {
      const category = await this.prisma.$transaction(async (tx) => {
        const created = await tx.menuCategory.create({
          data: { restaurantId, name: dto.name },
          select: categorySelect,
        });
        await this.audit.record(
          {
            actorId: user.id,
            action: 'menu.category_created',
            targetType: 'menu_category',
            targetId: created.id,
            metadata: { restaurantId },
            ipAddress,
          },
          tx,
        );
        return created;
      });
      return { category };
    } catch (error) {
      if (hasCode(error, 'P2002')) {
        throw new ConflictException(DUPLICATE_CATEGORY_MESSAGE);
      }
      throw error;
    }
  }

  async renameCategory(
    user: AuthenticatedUser,
    id: string,
    dto: CategoryDto,
    ipAddress?: string,
  ) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    try {
      const category = await this.prisma.$transaction(async (tx) => {
        // The restaurant is part of the condition, so another restaurant's category matches nothing.
        const result = await tx.menuCategory.updateMany({
          where: { id, restaurantId },
          data: { name: dto.name },
        });
        if (result.count !== 1) {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }
        await this.audit.record(
          {
            actorId: user.id,
            action: 'menu.category_updated',
            targetType: 'menu_category',
            targetId: id,
            metadata: { restaurantId, fields: 'name' },
            ipAddress,
          },
          tx,
        );
        const updated = await tx.menuCategory.findFirst({
          where: { id, restaurantId },
          select: categorySelect,
        });
        if (!updated) {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }
        return updated;
      });
      return { category };
    } catch (error) {
      if (hasCode(error, 'P2002')) {
        throw new ConflictException(DUPLICATE_CATEGORY_MESSAGE);
      }
      throw error;
    }
  }

  async deleteCategory(user: AuthenticatedUser, id: string, ipAddress?: string) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    const found = await this.prisma.menuCategory.findFirst({
      where: { id, restaurantId },
      select: { id: true },
    });
    if (!found) {
      throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
    }

    const dishes = await this.prisma.menuItem.count({
      where: { categoryId: id, restaurantId },
    });
    if (dishes > 0) {
      throw new ConflictException(CATEGORY_HAS_ITEMS_MESSAGE);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const result = await tx.menuCategory.deleteMany({
          where: { id, restaurantId },
        });
        if (result.count !== 1) {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }
        await this.audit.record(
          {
            actorId: user.id,
            action: 'menu.category_deleted',
            targetType: 'menu_category',
            targetId: id,
            metadata: { restaurantId },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      // The database also refuses to delete a category that still has dishes.
      if (hasCode(error, 'P2003')) {
        throw new ConflictException(CATEGORY_HAS_ITEMS_MESSAGE);
      }
      throw error;
    }

    return { message: 'Category deleted' };
  }

  async createItem(
    user: AuthenticatedUser,
    dto: CreateItemDto,
    ipAddress?: string,
  ) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    // The category must belong to THIS restaurant. Another restaurant's gets the same 404 as a missing one.
    const category = await this.prisma.menuCategory.findFirst({
      where: { id: dto.categoryId, restaurantId },
      select: { id: true },
    });
    if (!category) {
      throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
    }

    const existing = await this.prisma.menuItem.count({
      where: { restaurantId },
    });
    if (existing >= MAX_ITEMS) {
      throw new ConflictException(ITEM_LIMIT_MESSAGE);
    }

    const item = await this.prisma.$transaction(async (tx) => {
      const created = await tx.menuItem.create({
        data: {
          restaurantId,
          categoryId: dto.categoryId,
          name: dto.name,
          description: dto.description ?? null,
          priceInPence: dto.priceInPence,
          ...(dto.availability ? { availability: dto.availability } : {}),
        },
        select: itemSelect,
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'menu.item_created',
          targetType: 'menu_item',
          targetId: created.id,
          metadata: { restaurantId, categoryId: dto.categoryId },
          ipAddress,
        },
        tx,
      );
      return created;
    });

    return { item };
  }

  async updateItem(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateItemDto,
    ipAddress?: string,
  ) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    const data = changedItemFields(dto);
    const fields = Object.keys(data);
    if (fields.length === 0) {
      throw new BadRequestException(NO_CHANGES_MESSAGE);
    }

    const found = await this.prisma.menuItem.findFirst({
      where: { id, restaurantId },
      select: { id: true },
    });
    if (!found) {
      throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
    }

    if (dto.categoryId !== undefined) {
      const category = await this.prisma.menuCategory.findFirst({
        where: { id: dto.categoryId, restaurantId },
        select: { id: true },
      });
      if (!category) {
        throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
      }
    }

    const item = await this.prisma.$transaction(async (tx) => {
      const result = await tx.menuItem.updateMany({
        where: { id, restaurantId },
        data,
      });
      if (result.count !== 1) {
        throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'menu.item_updated',
          targetType: 'menu_item',
          targetId: id,
          // Field names only. The values are never logged.
          metadata: { restaurantId, fields: fields.join(',') },
          ipAddress,
        },
        tx,
      );
      const updated = await tx.menuItem.findFirst({
        where: { id, restaurantId },
        select: itemSelect,
      });
      if (!updated) {
        throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
      }
      return updated;
    });

    return { item };
  }

  async deleteItem(user: AuthenticatedUser, id: string, ipAddress?: string) {
    const restaurantId = await this.approvedRestaurantId(user.id);

    const photo = await this.prisma.menuItem.findFirst({
      where: { id, restaurantId },
      select: { imageUrl: true },
    });

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.menuItem.deleteMany({
        where: { id, restaurantId },
      });
      if (result.count !== 1) {
        throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'menu.item_deleted',
          targetType: 'menu_item',
          targetId: id,
          metadata: { restaurantId },
          ipAddress,
        },
        tx,
      );
    });
    // Only after the row is really gone.
    await deletePhoto(this.cloudinary, photo?.imageUrl);

    return { message: 'Dish deleted' };
  }

  // Sets the allergen information for one dish and marks it confirmed. An empty list means the
  // restaurant has confirmed that the dish contains none of the 14 regulated allergens.
  async setItemAllergens(
    user: AuthenticatedUser,
    id: string,
    codes: string[],
    ipAddress?: string,
  ) {
    const restaurantId = await this.approvedRestaurantId(user.id);
    const allergens = normaliseAllergens(codes);

    const item = await this.prisma.$transaction(async (tx) => {
      // The restaurant is part of the condition, so another restaurant's dish matches nothing.
      const result = await tx.menuItem.updateMany({
        where: { id, restaurantId },
        data: { allergens, allergensConfirmedAt: new Date() },
      });
      if (result.count !== 1) {
        throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'menu.item_allergens_confirmed',
          targetType: 'menu_item',
          targetId: id,
          // The allergen codes are logged on purpose: what a restaurant said about allergens, and
          // when, has legal weight. No names or prices are logged.
          metadata: {
            restaurantId,
            count: allergens.length,
            ...(allergens.length > 0 ? { allergens: allergens.join(',') } : {}),
          },
          ipAddress,
        },
        tx,
      );
      const updated = await tx.menuItem.findFirst({
        where: { id, restaurantId },
        select: itemSelect,
      });
      if (!updated) {
        throw new NotFoundException(ITEM_NOT_FOUND_MESSAGE);
      }
      return updated;
    });

    return { item };
  }
}