import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { EmailService } from '../auth/password-reset.js';
import { BookingStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Who hears what at each step. A missing line means that person is not emailed.
const MESSAGES: Record<BookingStatus, { customer?: string; chef?: string }> = {
  REQUESTED: {
    chef: 'You have a new booking request. Please send your price or decline.',
  },
  QUOTED: {
    customer: 'Your chef has sent a price. Please look and approve it.',
  },
  AWAITING_PAYMENT: {
    customer:
      'You approved the price. Your booking is confirmed only once you pay.',
    chef: 'The customer accepted your price. Please wait for their payment.',
  },
  CONFIRMED: {
    customer: 'We have received your payment. Your booking is confirmed.',
    chef: 'The booking is paid and confirmed. The full address is now visible to you.',
  },
  COMPLETED: {
    customer:
      'Your chef says the visit is done. Please confirm it, or report a problem.',
  },
  DECLINED: { customer: 'Sorry, the chef cannot take this booking.' },
  CANCELLED: {
    customer:
      'This booking has been cancelled. If you had paid, your money is being refunded.',
    chef: 'This booking has been cancelled.',
  },
  EXPIRED: {
    customer: 'This booking request has expired without an agreement.',
  },
};

// Same idea as the order emails: look for bookings whose status has moved on.
@Injectable()
export class BookingEmailsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('BookingEmails');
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
      const bookings = await this.prisma.chefBooking.findMany({
        where: {
          OR: [
            { emailedStatus: null },
            ...Object.values(BookingStatus).map((status) => ({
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
          date: true,
          customer: { select: { email: true } },
          chefProfile: {
            select: { displayName: true, user: { select: { email: true } } },
          },
        },
      });
      for (const booking of bookings) {
        // Claimed before sending, so it is never sent twice.
        const { count } = await this.prisma.chefBooking.updateMany({
          where: { id: booking.id, emailedStatus: booking.emailedStatus },
          data: { emailedStatus: booking.status },
        });
        if (count !== 1) continue;
        const web = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
        const day = booking.date.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
        const subject = `Booking ${booking.reference} with ${booking.chefProfile.displayName}, ${day}`;
        const { customer, chef } = MESSAGES[booking.status];
        const emails = [
          [booking.customer.email, customer, `${web}/bookings`],
          [
            booking.chefProfile.user.email,
            chef,
            `${web}/dashboard/chef/bookings`,
          ],
        ] as const;
        for (const [to, message, link] of emails) {
          if (!message) continue;
          try {
            await this.email.send(to, subject, `${message}\n\n${link}`);
          } catch (error) {
            this.logger.error(
              `${booking.reference}: ${error instanceof Error ? error.message : 'not sent'}`,
            );
          }
        }
      }
    } finally {
      this.busy = false;
    }
  }
}
