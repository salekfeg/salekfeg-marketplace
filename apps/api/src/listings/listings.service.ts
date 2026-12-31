import { Injectable, NotFoundException } from '@nestjs/common';
import { ListingStatus, MenuItemAvailability } from '../generated/prisma/client.js';
import { cleanPlaceName } from '../common/place-names.js';
import { allergenStatus } from '../common/allergens.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListChefsQuery, ListRestaurantsQuery } from './listing-queries.dto.js';

const DEFAULT_PAGE_SIZE = 12;

// Replaces each dish's raw allergen columns with the status we may show customers:
// unconfirmed, none of the 14, or the list it contains. The raw columns are never sent.
function withAllergenStatus<
  Category extends {
    items: Array<{ allergens: string[]; allergensConfirmedAt: Date | null }>;
  },
>(category: Category) {
  return {
    ...category,
    items: category.items.map(({ allergens, allergensConfirmedAt, ...rest }) => ({
      ...rest,
      allergenStatus: allergenStatus(allergens, allergensConfirmedAt),
    })),
  };
}

export const NOT_FOUND_MESSAGE = 'Not found';

// "select" lists exactly which columns may leave the API. Anything not listed
// (owner id, email, phone, rejection reason, review dates) can never be sent by accident.
const restaurantCardSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  cuisines: true,
  city: true,
  imageUrl: true,
} as const;

const chefCardSelect = {
  id: true,
  displayName: true,
  slug: true,
  bio: true,
  yearsOfExperience: true,
  specialities: true,
  cuisines: true,
  serviceAreas: true,
  photoUrl: true,
  lastSeenAt: true,
} as const;

// Visitors learn only whether the chef is here now, never when they were last seen.
const ONLINE_MS = 2 * 60_000;
function withPresence<T extends { lastSeenAt?: Date | null }>(chef: T) {
  const { lastSeenAt, ...rest } = chef;
  return {
    ...rest,
    online: !!lastSeenAt && Date.now() - lastSeenAt.getTime() < ONLINE_MS,
  };
}

function pagingFrom(query: { page?: number; pageSize?: number }) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

@Injectable()
export class ListingsService {
  constructor(private readonly prisma: PrismaService) {}

  async listRestaurants(query: ListRestaurantsQuery) {
    const { page, pageSize, skip, take } = pagingFrom(query);

    const where = {
      status: ListingStatus.APPROVED,
      ...(query.city
        ? { city: { equals: query.city, mode: 'insensitive' as const } }
        : {}),
      ...(query.cuisine ? { cuisines: { has: query.cuisine } } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.restaurant.findMany({
        where,
        select: restaurantCardSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      this.prisma.restaurant.count({ where }),
    ]);

    return { items, total, page, pageSize };
  }

  async getRestaurant(slug: string) {
    const restaurant = await this.prisma.restaurant.findFirst({
      where: { slug, status: ListingStatus.APPROVED },
      select: {
        ...restaurantCardSelect,
        addressLine: true,
        postcode: true,
        acceptsCollection: true,
        acceptsDelivery: true,
        ordersPaused: true,
        categories: {
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            items: {
              // Unavailable dishes are hidden from the public menu.
              where: {
                availability: {
                  in: [
                    MenuItemAvailability.AVAILABLE,
                    MenuItemAvailability.SOLD_OUT,
                  ],
                },
              },
              orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
              select: {
                id: true,
                name: true,
                description: true,
                priceInPence: true,
                availability: true,
                allergens: true,
                allergensConfirmedAt: true,
                imageUrl: true,
              },
            },
          },
        },
      },
    });

    // A draft, pending, rejected, suspended or missing restaurant all look the same.
    if (!restaurant) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // A category with no visible dishes is left out, so empty categories never leak through the API.
    return {
      ...restaurant,
      categories: restaurant.categories.map(withAllergenStatus).filter(
        (category) => category.items.length > 0,
      ),
    };
  }

  async listChefs(query: ListChefsQuery) {
    const { page, pageSize, skip, take } = pagingFrom(query);

    const where = {
      status: ListingStatus.APPROVED,
      ...(query.area
        ? {
            serviceAreas: { has: cleanPlaceName(query.area) },
          }
        : {}),
      ...(query.cuisine ? { cuisines: { has: query.cuisine } } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.chefProfile.findMany({
        where,
        select: chefCardSelect,
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      this.prisma.chefProfile.count({ where }),
    ]);

    return { items: items.map(withPresence), total, page, pageSize };
  }

  async getChef(slug: string) {
    const chef = await this.prisma.chefProfile.findFirst({
      where: { slug, status: ListingStatus.APPROVED },
      select: {
        ...chefCardSelect,
        availableWeekdays: true,
        minimumNoticeDays: true,
        portfolio: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, imageUrl: true },
        },
      
        packages: {
          // Inactive packages are hidden from the public profile.
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            description: true,
            indicativePriceInPence: true,
            imageUrl: true,
          },
        },
      },
    });

    if (!chef) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return withPresence(chef);
  }
}