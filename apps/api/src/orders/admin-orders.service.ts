import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  OrderStatus,
  PaymentStatus,
  type Prisma,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  movableOrderSelect,
  OrderLifecycleService,
} from './order-lifecycle.service.js';
import { isOrderReference } from './order-reference.js';
import { checkMove } from './order-status.js';
import { customerOrderSelect, toOrderView } from './order-view.js';

const select = {
  ...customerOrderSelect,
  paymentProvider: true,
  paymentReference: true,
} as const;

export const ADMIN_ORDER_NOT_FOUND_MESSAGE = 'Order not found.';
export const ADMIN_CANNOT_CANCEL_MESSAGE =
  'This order cannot be cancelled from its current status.';
export const ADMIN_NO_REFUND_OWED_MESSAGE = 'No refund is owed on this order.';

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: OrderLifecycleService,
  ) {}

  async list(status?: string, search?: string) {
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status: status as OrderStatus } : {}),
      ...(search ? { reference: { contains: search.toUpperCase() } } : {}),
    };
    const rows = await this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      select,
    });
    return rows.map(this.view);
  }

  async cancel(
    admin: AuthenticatedUser,
    reference: string,
    reason: string,
    ipAddress?: string,
  ) {
    const order = await this.find(reference, movableOrderSelect);
    const check = checkMove(
      order.status,
      OrderStatus.CANCELLED,
      order.fulfilment,
      'admin',
    );
    if (!check.ok) throw new ConflictException(ADMIN_CANNOT_CANCEL_MESSAGE);
    const moved = await this.lifecycle.move(order, {
      to: OrderStatus.CANCELLED,
      actorId: admin.id,
      reason,
      ipAddress,
    });
    if (!moved) throw new ConflictException(ADMIN_CANNOT_CANCEL_MESSAGE);
    return this.get(reference);
  }

  // For a refund that failed earlier. The timer also retries these.
  async retryRefund(reference: string) {
    const order = await this.find(reference, movableOrderSelect);
    const owed =
      order.paymentStatus === PaymentStatus.PAID &&
      (['CANCELLED', 'REJECTED', 'EXPIRED'] as OrderStatus[]).includes(
        order.status,
      );
    if (!owed) throw new ConflictException(ADMIN_NO_REFUND_OWED_MESSAGE);
    await this.lifecycle.refund(order);
    return this.get(reference);
  }

  private async get(reference: string) {
    return this.view(await this.find(reference, select));
  }

  private async find<S extends Prisma.OrderSelect>(
    reference: string,
    picked: S,
  ) {
    const row = isOrderReference(reference)
      ? await this.prisma.order.findUnique({
          where: { reference },
          select: picked,
        })
      : null;
    if (!row) throw new NotFoundException(ADMIN_ORDER_NOT_FOUND_MESSAGE);
    return row as Prisma.OrderGetPayload<{ select: S }>;
  }

  private view = (row: Prisma.OrderGetPayload<{ select: typeof select }>) => ({
    ...toOrderView(row),
    paymentProvider: row.paymentProvider,
    paymentReference: row.paymentReference,
    refundOwed:
      row.paymentStatus === PaymentStatus.PAID &&
      (['CANCELLED', 'REJECTED', 'EXPIRED'] as string[]).includes(row.status),
  });
}
