import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus, OrderStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  movableOrderSelect,
  OrderLifecycleService,
} from './order-lifecycle.service.js';
import { isOrderReference } from './order-reference.js';
import {
  ACTIVE_STATUSES,
  allowedMoves,
  checkMove,
  FINAL_STATUSES,
} from './order-status.js';
import { customerOrderSelect, toOrderView } from './order-view.js';
import type { RestaurantMoveDto } from './restaurant-orders.dto.js';

export const NO_RESTAURANT_MESSAGE = 'You do not have a restaurant yet.';
export const RESTAURANT_ORDER_NOT_FOUND_MESSAGE = 'Order not found.';
export const MOVE_NOT_ALLOWED_MESSAGE =
  'This order cannot be moved to that status.';
export const ORDER_MOVED_MESSAGE =
  'This order has changed. Please refresh and try again.';
export const REASON_REQUIRED_MESSAGE =
  'Give a reason so the customer knows why.';
export const NOT_APPROVED_MESSAGE =
  'Your restaurant is not approved, so you can only reject its orders.';

// What the restaurant may read: no customer id, payment reference or provider.
const restaurantOrderSelect = {
  ...customerOrderSelect,
  commissionInPence: true,
  expiresAt: true,
} as const;

@Injectable()
export class RestaurantOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: OrderLifecycleService,
  ) {}

  // The restaurant always comes from the session, never from the request.
  private async restaurantOf(userId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true },
    });
    if (!restaurant) throw new NotFoundException(NO_RESTAURANT_MESSAGE);
    return restaurant;
  }

  // Orders that were never paid for are never shown to the restaurant.
  async list(user: AuthenticatedUser, view: 'active' | 'past' = 'active') {
    const { id } = await this.restaurantOf(user.id);
    const active = view === 'active';
    const rows = await this.prisma.order.findMany({
      where: {
        restaurantId: id,
        placedAt: { not: null },
        status: { in: [...(active ? ACTIVE_STATUSES : FINAL_STATUSES)] },
      },
      // Active orders oldest first, so the longest wait is at the top.
      orderBy: { createdAt: active ? 'asc' : 'desc' },
      take: 100,
      select: restaurantOrderSelect,
    });
    return rows.map(toRestaurantView);
  }

  async findOne(user: AuthenticatedUser, reference: string) {
    const { id } = await this.restaurantOf(user.id);
    const row = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: { reference, restaurantId: id, placedAt: { not: null } },
          select: restaurantOrderSelect,
        })
      : null;
    if (!row) throw new NotFoundException(RESTAURANT_ORDER_NOT_FOUND_MESSAGE);
    return toRestaurantView(row);
  }

  async move(
    user: AuthenticatedUser,
    reference: string,
    dto: RestaurantMoveDto,
    ipAddress?: string,
  ) {
    const restaurant = await this.restaurantOf(user.id);
    const order = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: {
            reference,
            restaurantId: restaurant.id,
            placedAt: { not: null },
          },
          select: movableOrderSelect,
        })
      : null;
    if (!order) throw new NotFoundException(RESTAURANT_ORDER_NOT_FOUND_MESSAGE);

    const check = checkMove(
      order.status,
      dto.status,
      order.fulfilment,
      'restaurant',
    );
    if (!check.ok) throw new ConflictException(MOVE_NOT_ALLOWED_MESSAGE);
    if (
      restaurant.status !== ListingStatus.APPROVED &&
      dto.status !== OrderStatus.REJECTED
    ) {
      throw new ConflictException(NOT_APPROVED_MESSAGE);
    }
    if (check.reasonRequired && !dto.reason) {
      throw new BadRequestException(REASON_REQUIRED_MESSAGE);
    }

    const now = new Date();
    const accepting = dto.status === OrderStatus.ACCEPTED;
    const answering = order.status === OrderStatus.PLACED;
    const moved = await this.lifecycle.move(order, {
      to: dto.status,
      actorId: user.id,
      reason: dto.status === OrderStatus.REJECTED ? dto.reason : null,
      data: {
        ...(answering ? { respondedAt: now } : {}),
        ...(dto.status === OrderStatus.COMPLETED ? { completedAt: now } : {}),
      },
      // The 10 minutes are over even if the timer has not run yet.
      where: accepting ? { expiresAt: { gt: now } } : {},
      ipAddress,
    });
    if (!moved) throw new ConflictException(ORDER_MOVED_MESSAGE);
    return this.findOne(user, reference);
  }
}

function toRestaurantView(
  row: Parameters<typeof toOrderView>[0] & {
    commissionInPence: number;
    expiresAt: Date | null;
  },
) {
  const {
    restaurantName: _name,
    statusLabel: _label,
    ...order
  } = toOrderView(row);
  return {
    ...order,
    commissionInPence: row.commissionInPence,
    acceptBy: row.status === OrderStatus.PLACED ? row.expiresAt : null,
    allowedMoves: allowedMoves(row.status, row.fulfilment, 'restaurant'),
  };
}
