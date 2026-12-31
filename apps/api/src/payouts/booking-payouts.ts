import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PAYOUT_GATEWAY, type PayoutGateway } from './payout-gateway.js';

const refusal = (message: string, status = 409) =>
  new HttpException({ error: 'BOOKING_PAYOUT', message }, status);

const AUTO_RELEASE_MS = 48 * 3_600_000;

// Commission is 10% of the cooking price only. Ingredient money goes to the chef in full.
export function chefEarnings(priceInPence: number, ingredientsInPence: number) {
  const commission = Math.floor((priceInPence - ingredientsInPence + 5) / 10);
  return priceInPence - commission;
}

// Finished, not disputed by the customer, and either confirmed by them or 48 hours old.
const releasable = (): Prisma.ChefBookingWhereInput => ({
  status: 'COMPLETED',
  problemReportedAt: null,
  payoutStatus: { not: 'CANCELLED' },
  OR: [
    { customerConfirmedAt: { not: null } },
    { completedAt: { lte: new Date(Date.now() - AUTO_RELEASE_MS) } },
  ],
});

@Injectable()
export class BookingPayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PAYOUT_GATEWAY) private readonly gateway: PayoutGateway | null,
    @Inject(PAYMENT_PROVIDER)
    private readonly payments: PaymentProvider | null,
  ) {}

  async complete(user: AuthenticatedUser, reference: string) {
    await this.change(
      {
        reference,
        status: 'CONFIRMED',
        chefProfile: { userId: user.id },
        date: { lte: new Date() },
      },
      { status: 'COMPLETED', completedAt: new Date() },
      'Only a paid booking can be marked done, on or after its date.',
    );
    await this.record(user.id, 'booking.completed', reference);
  }

  async confirmVisit(user: AuthenticatedUser, reference: string) {
    await this.change(
      {
        reference,
        customerId: user.id,
        status: 'COMPLETED',
        customerConfirmedAt: null,
        problemReportedAt: null,
      },
      { customerConfirmedAt: new Date() },
      'This booking cannot be confirmed.',
    );
    await this.record(user.id, 'booking.visit_confirmed', reference);
  }

  // Also covers a chef who never arrived, and a customer asking to cancel before the date.
  async reportProblem(
    user: AuthenticatedUser,
    reference: string,
    note: string,
  ) {
    await this.change(
      {
        reference,
        customerId: user.id,
        status: { in: ['CONFIRMED', 'COMPLETED'] },
        payoutStatus: { in: ['NOT_ELIGIBLE', 'FAILED'] },
      },
      { problemReportedAt: new Date(), problemNote: note },
      'A problem cannot be reported on this booking.',
    );
    await this.record(user.id, 'booking.problem_reported', reference);
  }

  // Only for bookings the chef has not been paid for. Always the full amount.
  async cancelByAdmin(
    admin: AuthenticatedUser,
    reference: string,
    reason: string,
  ) {
    await this.cancelAndRefund(admin, { reference }, reason);
  }

  // A chef who cannot come: the customer gets everything back.
  async cancelByChef(
    user: AuthenticatedUser,
    reference: string,
    reason: string,
  ) {
    await this.cancelAndRefund(
      user,
      { reference, chefProfile: { userId: user.id } },
      reason,
      'CONFIRMED',
    );
  }

  private async cancelAndRefund(
    actor: AuthenticatedUser,
    which: Prisma.ChefBookingWhereInput,
    reason: string,
    only?: 'CONFIRMED',
  ) {
    const booking = await this.prisma.chefBooking.findFirst({
      where: { ...which, status: only ?? { in: ['CONFIRMED', 'COMPLETED'] } },
    });
    if (!booking?.stripePaymentIntentId || !booking.priceInPence) {
      throw refusal('This booking cannot be cancelled and refunded.');
    }
    if (!this.payments) throw refusal('Refunds are not available.', 503);
    const found = await this.payments.inspectPayment?.(
      booking.stripePaymentIntentId,
    );
    if (found === null)
      throw refusal('Stripe could not be checked. Try again.', 503);
    if (found?.disputed) {
      throw refusal('This payment has a dispute. Handle it in Stripe.');
    }
    // Claimed first, so no payout can be approved while the money is going back.
    await this.change(
      {
        id: booking.id,
        status: booking.status,
        payoutStatus: {
          in: ['NOT_ELIGIBLE', 'ELIGIBLE', 'FAILED', 'CANCELLED'],
        },
        stripeTransferId: null,
      },
      { payoutStatus: 'CANCELLED' },
      'The chef is already being paid for this booking.',
    );
    const refunded = await this.payments.refund({
      paymentReference: booking.stripePaymentIntentId,
      amountInPence: booking.priceInPence,
    });
    if (!refunded.ok) {
      throw refusal('The refund did not go through. Try again.', 502);
    }
    await this.prisma.chefBooking.update({
      where: { id: booking.id },
      data: { status: 'CANCELLED', declineReason: reason },
    });
    await this.record(
      actor.id,
      'booking.cancelled_and_refunded',
      booking.reference,
    );
  }

  async clearProblem(admin: AuthenticatedUser, reference: string) {
    await this.change(
      { reference, problemReportedAt: { not: null } },
      { problemReportedAt: null },
      'There is no open problem.',
    );
    await this.record(admin.id, 'booking.problem_cleared', reference);
  }

  async list() {
    const rows = await this.prisma.chefBooking.findMany({
      // Cancelled ones are listed only if money had been taken.
      where: {
        OR: [
          { status: { in: ['CONFIRMED', 'COMPLETED'] } },
          { status: 'CANCELLED', paidAt: { not: null } },
        ],
      },
      orderBy: { date: 'desc' },
      take: 100,
      include: { chefProfile: { select: { displayName: true } } },
    });
    const old = Date.now() - AUTO_RELEASE_MS;
    return rows.map((r) => ({
      reference: r.reference,
      chefName: r.chefProfile.displayName,
      customerName: r.customerName,
      totalInPence: r.priceInPence ?? 0,
      chefEarningsInPence: chefEarnings(
        r.priceInPence ?? 0,
        r.ingredientsInPence,
      ),
      payoutStatus: r.payoutStatus,
      status: r.status,
      problemNote: r.problemReportedAt ? r.problemNote : null,
      canCancel:
        r.status !== 'CANCELLED' &&
        r.payoutStatus !== 'TRANSFERRED' &&
        r.payoutStatus !== 'APPROVED',
      canApprove:
        r.payoutStatus !== 'CANCELLED' &&
        r.status === 'COMPLETED' &&
        !r.problemReportedAt &&
        r.payoutStatus !== 'TRANSFERRED' &&
        (!!r.customerConfirmedAt ||
          (r.completedAt?.getTime() ?? Infinity) <= old),
    }));
  }

  async approve(admin: AuthenticatedUser, reference: string) {
    const gateway = this.gateway;
    if (!gateway) throw refusal('Payouts are not configured.', 503);
    const booking = await this.prisma.chefBooking.findFirst({
      where: { ...releasable(), reference },
      include: { chefProfile: true },
    });
    if (!booking || !booking.stripePaymentIntentId || !booking.priceInPence) {
      throw refusal('This booking is not ready to be paid out.');
    }
    const chef = booking.chefProfile;
    if (chef.userId === admin.id) {
      throw refusal('You cannot approve your own payout.');
    }
    if (
      chef.stripeAccountStatus !== 'ACTIVE' ||
      !chef.stripeConnectedAccountId
    ) {
      throw refusal('The chef has not finished payout setup.');
    }
    const found = await this.payments?.inspectPayment?.(
      booking.stripePaymentIntentId,
    );
    if (found === null)
      throw refusal('Stripe could not be checked. Try again.', 503);
    if (found?.disputed) throw refusal('This payment has a dispute.');

    // APPROVED means an earlier try got no answer: it is repeated with the same key.
    const attempt =
      booking.payoutStatus === 'APPROVED'
        ? booking.payoutAttempts
        : booking.payoutAttempts + 1;
    const amount = chefEarnings(
      booking.priceInPence,
      booking.ingredientsInPence,
    );
    await this.change(
      {
        ...releasable(),
        reference,
        payoutStatus: booking.payoutStatus,
        payoutAttempts: booking.payoutAttempts,
        stripeTransferId: null,
      },
      {
        payoutStatus: 'APPROVED',
        payoutAttempts: attempt,
        chefEarningsInPence: amount,
      },
      'The booking changed. Reload the page.',
    );
    const result = await gateway.createTransfer({
      amountInPence: amount,
      currency: 'GBP',
      destinationAccountId: chef.stripeConnectedAccountId,
      orderReference: reference,
      orderId: booking.id,
      paymentIntentId: booking.stripePaymentIntentId,
      idempotencyKey: `booking-transfer-${booking.id}-${attempt}`,
    });
    if (!result.ok) {
      if (result.definitive) {
        await this.prisma.chefBooking.update({
          where: { id: booking.id },
          data: { payoutStatus: 'FAILED' },
        });
      }
      throw refusal(`The transfer did not go through: ${result.message}`, 502);
    }
    await this.prisma.chefBooking.update({
      where: { id: booking.id },
      data: {
        payoutStatus: 'TRANSFERRED',
        stripeTransferId: result.transferId,
      },
    });
    await this.record(admin.id, 'booking.payout_transferred', reference);
  }

  private async change(
    where: Prisma.ChefBookingWhereInput,
    data: Prisma.ChefBookingUpdateManyMutationInput,
    message: string,
  ) {
    const { count } = await this.prisma.chefBooking.updateMany({ where, data });
    if (count !== 1) throw refusal(message);
  }

  private record(actorId: string, action: string, reference: string) {
    return this.audit.record({
      actorId,
      action,
      targetType: 'chef_booking',
      targetId: reference,
      metadata: {},
    });
  }
}

class ReasonDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 300)
  reason!: string;
}

class ProblemDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 500)
  note!: string;
}

@Controller()
@UseGuards(SessionAuthGuard)
export class BookingVisitsController {
  constructor(private readonly bookings: BookingPayoutsService) {}

  @Post('me/chef/bookings/:reference/complete')
  @HttpCode(204)
  complete(@CurrentUser() u: AuthenticatedUser, @Param('reference') r: string) {
    return this.bookings.complete(u, r);
  }

  @Post('me/chef/bookings/:reference/cancel-paid')
  @HttpCode(204)
  cancelPaid(
    @CurrentUser() u: AuthenticatedUser,
    @Param('reference') r: string,
    @Body() dto: ReasonDto,
  ) {
    return this.bookings.cancelByChef(u, r, dto.reason);
  }

  @Post('bookings/:reference/confirm-visit')
  @HttpCode(204)
  confirm(@CurrentUser() u: AuthenticatedUser, @Param('reference') r: string) {
    return this.bookings.confirmVisit(u, r);
  }

  @Post('bookings/:reference/problem')
  @HttpCode(204)
  problem(
    @CurrentUser() u: AuthenticatedUser,
    @Param('reference') r: string,
    @Body() dto: ProblemDto,
  ) {
    return this.bookings.reportProblem(u, r, dto.note);
  }
}

@Controller('admin/booking-payouts')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('ADMIN')
export class BookingPayoutsController {
  constructor(private readonly bookings: BookingPayoutsService) {}

  @Get()
  list() {
    return this.bookings.list();
  }

  @Post(':reference/approve')
  @HttpCode(204)
  approve(@CurrentUser() u: AuthenticatedUser, @Param('reference') r: string) {
    return this.bookings.approve(u, r);
  }

  @Post(':reference/refund')
  @HttpCode(204)
  refund(
    @CurrentUser() u: AuthenticatedUser,
    @Param('reference') r: string,
    @Body() dto: ReasonDto,
  ) {
    return this.bookings.cancelByAdmin(u, r, dto.reason);
  }

  @Post(':reference/clear-problem')
  @HttpCode(204)
  clear(@CurrentUser() u: AuthenticatedUser, @Param('reference') r: string) {
    return this.bookings.clearProblem(u, r);
  }
}
