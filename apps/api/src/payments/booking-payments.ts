import {
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './payment-provider.js';

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

// The customer pays the whole quoted price. The money stays with Salekfeg until the visit is done.
@Injectable()
export class BookingPaymentsService {
  private readonly logger = new Logger('BookingPayments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDER)
    private readonly payments: PaymentProvider | null,
  ) {}

  async pay(user: AuthenticatedUser, reference: string) {
    const booking = await this.prisma.chefBooking.findFirst({
      where: { reference, customerId: user.id },
      select: {
        id: true,
        status: true,
        date: true,
        priceInPence: true,
        stripeCheckoutSessionId: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    const today = new Date(new Date().toISOString().slice(0, 10));
    if (
      booking.status !== 'AWAITING_PAYMENT' ||
      !booking.priceInPence ||
      booking.date < today
    ) {
      throw refusal(409, 'NOT_PAYABLE', 'This booking cannot be paid for.');
    }
    const payments = this.payments;
    if (!payments?.createCheckout || !payments.findCheckout) {
      throw refusal(503, 'PAYMENT_UNAVAILABLE', 'Payments are not available.');
    }
    // An earlier checkout is reused, so the customer cannot end up paying twice.
    const previous = booking.stripeCheckoutSessionId;
    if (previous) {
      const found = await payments.findCheckout(previous);
      if (found.state === 'open') return { url: found.url };
      if (found.state === 'paid') {
        throw refusal(
          409,
          'PAYMENT_CONFIRMING',
          'We are confirming your payment. Please do not pay again.',
        );
      }
      if (found.state === 'unavailable') {
        throw refusal(503, 'PAYMENT_UNAVAILABLE', 'Please try again shortly.');
      }
    }
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true },
    });
    const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
    const result = await payments.createCheckout({
      booking: true,
      orderId: booking.id,
      orderReference: reference,
      amountInPence: booking.priceInPence,
      currency: 'GBP',
      customerEmail: account?.email,
      successUrl: `${origin}/bookings?payment=success&booking=${reference}`,
      cancelUrl: `${origin}/bookings`,
      idempotencyKey: `booking-${booking.id}-${previous ?? 'first'}`,
    });
    if (!result.ok) {
      this.logger.error(`Checkout for ${reference}: ${result.message}`);
      throw refusal(503, 'PAYMENT_UNAVAILABLE', 'Please try again shortly.');
    }
    await this.prisma.chefBooking.update({
      where: { id: booking.id },
      data: { stripeCheckoutSessionId: result.sessionId },
    });
    return { url: result.url };
  }

  // A backup for a late or missed webhook. The answer comes from Stripe, never from the browser.
  async checkPayment(user: AuthenticatedUser, reference: string) {
    const booking = await this.prisma.chefBooking.findFirst({
      where: { reference, customerId: user.id, status: 'AWAITING_PAYMENT' },
      select: { id: true, stripeCheckoutSessionId: true },
    });
    if (booking?.stripeCheckoutSessionId) {
      const found = await this.payments?.findCheckout?.(
        booking.stripeCheckoutSessionId,
      );
      if (found?.state === 'paid' && found.payment) {
        const { intentId, amountInPence, currency } = found.payment;
        await this.confirm(booking.id, intentId, amountInPence, currency);
      }
    }
    return { checked: true };
  }

  // Called with facts from Stripe: its signed webhook, or the check above.
  async confirm(
    bookingId: string,
    paymentIntentId: string,
    amountInPence: number,
    currency: string,
  ): Promise<boolean> {
    const booking = await this.prisma.chefBooking.findUnique({
      where: { id: bookingId },
      select: { priceInPence: true, stripePaymentIntentId: true },
    });
    if (!booking) return false;
    if (booking.stripePaymentIntentId === paymentIntentId) return true;
    const { count } = await this.prisma.chefBooking.updateMany({
      where: {
        id: bookingId,
        status: 'AWAITING_PAYMENT',
        priceInPence: amountInPence,
      },
      data: {
        status: 'CONFIRMED',
        stripePaymentIntentId: paymentIntentId,
        paidAt: new Date(),
      },
    });
    if (count === 1 && currency.toLowerCase() === 'gbp') {
      await this.record('booking.paid', bookingId, paymentIntentId);
      return true;
    }
    // The webhook and the page check can arrive together. The other one may just have done it.
    const now = await this.prisma.chefBooking.findUnique({
      where: { id: bookingId },
      select: { stripePaymentIntentId: true },
    });
    if (now?.stripePaymentIntentId === paymentIntentId) return true;
    // Cancelled, already paid or the wrong amount: the money goes straight back.
    this.logger.error(
      `Refunding unexpected booking payment ${paymentIntentId}`,
    );
    const refunded = await this.payments?.refund({
      paymentReference: paymentIntentId,
      amountInPence,
    });
    if (!refunded?.ok)
      throw new Error('The refund failed. Send the event again.');
    await this.record('booking.payment_refunded', bookingId, paymentIntentId);
    return true;
  }

  private record(action: string, targetId: string, paymentIntentId: string) {
    return this.audit.record({
      actorId: null,
      action,
      targetType: 'chef_booking',
      targetId,
      metadata: { paymentIntentId },
    });
  }
}

@Controller('bookings')
@UseGuards(SessionAuthGuard)
export class BookingPaymentsController {
  constructor(private readonly bookings: BookingPaymentsService) {}

  @Post(':reference/pay')
  @HttpCode(200)
  pay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
  ) {
    return this.bookings.pay(user, reference);
  }

  @Post(':reference/check-payment')
  @HttpCode(200)
  check(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reference') reference: string,
  ) {
    return this.bookings.checkPayment(user, reference);
  }
}
