import {
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { BookingEmailsService } from './booking-emails.js';
import { EmailService } from '../auth/password-reset.js';
import { OrderStatus } from '../generated/prisma/client.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

// What the customer is told at each step. A step that is not listed sends nothing.
const CUSTOMER: Partial<Record<OrderStatus, string>> = {
  PLACED:
    'We have received your payment and sent your order to the restaurant.',
  ACCEPTED: 'The restaurant has accepted your order.',
  READY: 'Your order is ready.',
  OUT_FOR_DELIVERY: 'Your order is on its way.',
  COMPLETED:
    'Your order is complete. Please confirm in My orders that you received it.',
  REJECTED: 'Sorry, the restaurant could not take your order.',
  CANCELLED: 'Your order was cancelled.',
  EXPIRED:
    'Sorry, the restaurant did not answer in time, so your order has expired.',
};

// Rather than adding an email to every place an order can change (screens, Stripe, timeouts),
// this looks for orders whose status has moved on since the last email.
@Injectable()
export class OrderEmailsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('OrderEmails');
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    if (!process.env.RESEND_API_KEY?.trim() || process.env.NODE_ENV === 'test')
      return;
    this.timer = setInterval(() => {
      this.sendDue().catch((error: unknown) =>
        this.logger.error(error instanceof Error ? error.message : 'Failed'),
      );
    }, 15_000);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async sendDue(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const orders = await this.prisma.order.findMany({
        where: {
          status: { not: OrderStatus.PENDING_PAYMENT },
          // An unpaid order that is dropped is not news.
          placedAt: { not: null },
          OR: [
            { emailedStatus: null },
            ...Object.values(OrderStatus).map((status) => ({
              status,
              emailedStatus: { not: status },
            })),
          ],
        },
        orderBy: { updatedAt: 'asc' },
        take: 10,
        select: {
          id: true,
          reference: true,
          status: true,
          emailedStatus: true,
          restaurantName: true,
          customer: { select: { email: true } },
          restaurant: { select: { owner: { select: { email: true } } } },
        },
      });
      for (const order of orders) {
        // Claimed before sending, so two servers never send the same email.
        const { count } = await this.prisma.order.updateMany({
          where: { id: order.id, emailedStatus: order.emailedStatus },
          data: { emailedStatus: order.status },
        });
        if (count !== 1) continue;
        try {
          await this.tell(order);
        } catch (error) {
          this.logger.error(
            `${order.reference}: ${error instanceof Error ? error.message : 'not sent'}`,
          );
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private async tell(order: {
    reference: string;
    status: OrderStatus;
    restaurantName: string;
    customer: { email: string };
    restaurant: { owner: { email: string } };
  }) {
    const web = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
    const message = CUSTOMER[order.status];
    if (message) {
      await this.email.send(
        order.customer.email,
        `Order ${order.reference} from ${order.restaurantName}`,
        `${message}\n\nSee your order: ${web}/orders`,
      );
    }
    if (order.status === OrderStatus.PLACED) {
      await this.email.send(
        order.restaurant.owner.email,
        `New order ${order.reference}`,
        `You have a new paid order. Please accept or reject it soon:\n\n${web}/dashboard/restaurant/orders`,
      );
    }
  }
}

@Module({
  imports: [PrismaModule],
  providers: [EmailService, OrderEmailsService, BookingEmailsService],
})
export class NotificationsModule {}
