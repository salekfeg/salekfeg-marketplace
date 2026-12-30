import {
  HttpException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
} from '../generated/prisma/client.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/payment-provider.js';
import {
  effectiveCommissionBasisPoints,
  isSupportedCurrency,
} from '../payments/money.js';
import { canReceiveTransfers } from '../payments/connect-gateway.js';
import { COMMISSION_POLICY_VERSION } from '../payments/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  buildOrder,
  orderDeadlines,
  type BuiltOrder,
} from './order-builder.js';
import {
  movableOrderSelect,
  OrderLifecycleService,
} from './order-lifecycle.service.js';
import { orderContactFrom } from './order-contact.js';
import {
  statusForBuildFailure,
  statusForChargeFailure,
} from './order-errors.js';
import { isOrderReference, newOrderReference } from './order-reference.js';
import { customerOrderSelect, toOrderView } from './order-view.js';
import type { PlaceOrderDto, QuoteOrderDto } from './place-order.dto.js';

// Commission is between the platform and the restaurant, so the customer never receives it.
const toQuoteTotals = ({
  commissionInPence: _hidden,
  ...totals
}: BuiltOrder['totals']) => totals;

export const PAYMENTS_UNAVAILABLE_MESSAGE =
  'Payments are not available right now. Please try again later.';
export const PAYMENT_UNCONFIRMED_MESSAGE =
  'We could not confirm your payment. Please check your orders before trying again.';
export const ORDER_NOT_SAVED_MESSAGE =
  'We could not complete your order. Your payment has been refunded.';
export const ORDER_NOT_REFUNDED_MESSAGE =
  'We could not complete your order. Please do not try again. Contact support about your payment.';
export const ORDER_IN_PROGRESS_MESSAGE =
  'This order is still being processed. Please check your orders before trying again.';
export const ORDER_ATTEMPT_DECLINED_MESSAGE = 'Your payment was declined.';
export const ORDER_ATTEMPT_REFUNDED_MESSAGE =
  'This order did not go through and your payment was refunded. Please start a new checkout.';
export const PAYMENT_WINDOW_CLOSED_MESSAGE =
  'The time to pay for this order has passed. Please start a new order.';
export const PAYMENT_CONFIRMING_MESSAGE =
  'We are confirming your payment. Please do not pay again. Check My orders shortly.';
export const CANNOT_CONFIRM_MESSAGE =
  'This order cannot be confirmed yet. It must be completed by the restaurant first.';
export const CANNOT_REPORT_MESSAGE =
  'A problem can no longer be reported here. Please contact support.';
export const CANNOT_CANCEL_MESSAGE =
  'This order can no longer be cancelled here. Please contact support.';
export const ORDER_NOT_FOUND_MESSAGE = 'Order not found.';

const REFERENCE_ATTEMPTS = 5;
const RESUME_WINDOW_MS = 25 * 60_000;
const LIST_LIMIT = 50;

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

// Prisma reports a duplicate value in a unique column with the code P2002.
const isDuplicate = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'P2002';

type Attempt = {
  id: string;
  reference: string;
  status: OrderStatus;
  totalInPence: number;
  currency: string;
  paymentStatus: PaymentStatus;
  placedAt: Date | null;
};

interface SavedOrder {
  id: string;
  reference: string;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger('Orders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lifecycle: OrderLifecycleService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider | null,
  ) {}

  async place(user: AuthenticatedUser, dto: PlaceOrderDto, ipAddress?: string) {
    // A repeat of an earlier attempt gets that attempt's answer, even if the restaurant has since closed.
    const earlier = await this.findAttempt(user.id, dto.checkoutKey);
    if (earlier) return this.repeatAnswer(user, earlier);

    // Nothing is saved when no payment provider may be used.
    const payments = this.payments;
    if (!payments) {
      throw refusal(503, 'PAYMENTS_UNAVAILABLE', PAYMENTS_UNAVAILABLE_MESSAGE);
    }

    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { firstName: true, lastName: true, phone: true },
    });
    const contact = orderContactFrom({
      firstName: account?.firstName ?? '',
      lastName: account?.lastName ?? '',
      // The typed number is used only when the account has none.
      phone: account?.phone || dto.phone || null,
    });
    if (!contact.ok) {
      throw refusal(409, 'PHONE_REQUIRED', contact.message);
    }

    const { built, restaurant } = await this.price(dto);

    // A token payment needs the browser's one-time token. A hosted checkout does not.
    if (payments.mode === 'token' && !dto.paymentToken) {
      throw refusal(
        400,
        'PAYMENT_TOKEN_REQUIRED',
        'A payment token is required.',
      );
    }

    // Saved BEFORE charging, so there is never a payment without an order to find it by.
    const saved = await this.savePending(
      user.id,
      dto,
      built.order,
      {
        id: restaurant.id,
        name: restaurant.name,
        currency: restaurant.currency,
      },
      { name: contact.name, phone: contact.phone },
      payments.name,
    );
    // The same attempt arrived twice at once and the other request saved first. Only it charges.
    if ('earlier' in saved) return this.repeatAnswer(user, saved.earlier);
    const amountInPence = built.order.totals.totalInPence;

    // Hosted checkout: the customer pays on the provider's page, and only a verified webhook can
    // place the order. Nothing the browser says can.
    if (payments.mode === 'redirect') {
      return this.startCheckout(user, {
        id: saved.id,
        reference: saved.reference,
        totalInPence: amountInPence,
        currency: restaurant.currency,
      });
    }

    let charge;
    try {
      charge = await payments.charge({
        amountInPence,
        orderReference: saved.reference,
        paymentToken: dto.paymentToken!,
      });
    } catch (error) {
      // We do not know whether money moved, so the order stays PENDING_PAYMENT to be checked.
      this.logger.error(
        `Payment outcome unknown for order ${saved.reference}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw refusal(503, 'PAYMENT_UNCONFIRMED', PAYMENT_UNCONFIRMED_MESSAGE);
    }

    if (!charge.ok) {
      await this.markFailed(user.id, saved, charge.reason, ipAddress);
      throw refusal(
        statusForChargeFailure(charge.reason),
        charge.reason,
        charge.message,
      );
    }

    try {
      await this.markPlaced(
        user.id,
        saved,
        charge.paymentReference,
        built.order.prepTimeMinutes,
        amountInPence,
        ipAddress,
      );
    } catch (error) {
      this.logger.error(
        `Order ${saved.reference} was paid (${charge.paymentReference}) but could not be saved`,
        error instanceof Error ? error.stack : String(error),
      );
      await this.undoPayment(
        payments,
        saved,
        charge.paymentReference,
        amountInPence,
      );
    }

    return this.findOne(user, saved.reference);
  }

  // Makes (or, for a repeated request, finds again) the hosted checkout for an unpaid order.
  private async startCheckout(
    user: AuthenticatedUser,
    order: {
      id: string;
      reference: string;
      totalInPence: number;
      currency: string;
    },
  ) {
    const payments = this.payments;
    if (!payments?.createCheckout) {
      throw refusal(503, 'PAYMENTS_UNAVAILABLE', PAYMENTS_UNAVAILABLE_MESSAGE);
    }
    // A checkout already saved for this order is reused, never made again.
    const saved = await this.prisma.payment.findFirst({
      where: { orderId: order.id },
      orderBy: { createdAt: 'desc' },
      select: { stripeCheckoutSessionId: true },
    });
    if (saved?.stripeCheckoutSessionId && payments.findCheckout) {
      const found = await payments.findCheckout(saved.stripeCheckoutSessionId);
      if (found.state === 'open') {
        return {
          ...(await this.findOne(user, order.reference)),
          checkoutUrl: found.url,
        };
      }
      if (found.state === 'paid') {
        throw refusal(409, 'PAYMENT_CONFIRMING', PAYMENT_CONFIRMING_MESSAGE);
      }
      if (found.state === 'expired') {
        throw refusal(
          409,
          'PAYMENT_WINDOW_CLOSED',
          PAYMENT_WINDOW_CLOSED_MESSAGE,
        );
      }
      this.logger.error(
        `Could not read checkout for ${order.reference}: ${found.message}`,
      );
      throw refusal(503, 'PAYMENT_UNAVAILABLE', PAYMENTS_UNAVAILABLE_MESSAGE);
    }
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true },
    });
    const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
    const checkout = await payments.createCheckout({
      orderId: order.id,
      orderReference: order.reference,
      amountInPence: order.totalInPence,
      currency: order.currency,
      customerEmail: account?.email,
      successUrl: `${origin}/orders?payment=success&order=${order.reference}`,
      cancelUrl: `${origin}/orders?payment=cancelled`,
      idempotencyKey: `checkout-${order.id}`,
    });
    if (!checkout.ok) {
      // The order stays PENDING_PAYMENT. Trying again reuses it, and a clean-up cancels it later.
      this.logger.error(
        `Could not start checkout for ${order.reference}: ${checkout.message}`,
      );
      throw refusal(503, 'PAYMENT_UNAVAILABLE', PAYMENTS_UNAVAILABLE_MESSAGE);
    }

    try {
      await this.prisma.payment.create({
        data: {
          orderId: order.id,
          stripeCheckoutSessionId: checkout.sessionId,
          amountInPence: order.totalInPence,
          currency: order.currency,
        },
      });
    } catch (error) {
      // A repeated request already recorded this checkout.
      if (!isDuplicate(error)) throw error;
    }
    return {
      ...(await this.findOne(user, order.reference)),
      checkoutUrl: checkout.url,
    };
  }

  private findAttempt(customerId: string, checkoutKey: string) {
    return this.prisma.order.findFirst({
      where: { customerId, checkoutKey },
      select: {
        id: true,
        reference: true,
        status: true,
        totalInPence: true,
        currency: true,
        paymentStatus: true,
        placedAt: true,
      },
    });
  }

  // What to say when a checkout attempt is sent again. It never charges.
  private async repeatAnswer(user: AuthenticatedUser, earlier: Attempt) {
    if (earlier.placedAt) return this.findOne(user, earlier.reference);
    // Still waiting for the customer to pay on the hosted page: give back the same checkout.
    if (
      earlier.status === OrderStatus.PENDING_PAYMENT &&
      this.payments?.mode === 'redirect'
    ) {
      return this.startCheckout(user, earlier);
    }
    if (earlier.paymentStatus === PaymentStatus.FAILED) {
      throw refusal(402, 'DECLINED', ORDER_ATTEMPT_DECLINED_MESSAGE);
    }
    if (earlier.paymentStatus === PaymentStatus.REFUNDED) {
      throw refusal(409, 'ORDER_REFUNDED', ORDER_ATTEMPT_REFUNDED_MESSAGE);
    }
    throw refusal(409, 'ORDER_IN_PROGRESS', ORDER_IN_PROGRESS_MESSAGE);
  }

  // Only the logged-in customer's own orders, newest first.
  async list(user: AuthenticatedUser) {
    const rows = await this.prisma.order.findMany({
      where: { customerId: user.id },
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
      select: customerOrderSelect,
    });
    return rows.map(toOrderView);
  }

  // The total the customer will pay, worked out without saving or charging anything.
  async quote(dto: QuoteOrderDto) {
    const { built } = await this.price(dto);
    return {
      totals: toQuoteTotals(built.order.totals),
      lines: built.order.lines.length,
      // How the customer will pay: 'redirect' means a hosted payment page.
      paymentMode: this.payments?.mode ?? null,
    };
  }

  private async price(dto: QuoteOrderDto) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: dto.restaurantId },
      select: {
        id: true,
        name: true,
        status: true,
        ordersPaused: true,
        acceptsCollection: true,
        acceptsDelivery: true,
        deliveryFeeInPence: true,
        minimumOrderInPence: true,
        deliveryPostcodeAreas: true,
        prepTimeMinutes: true,
        commissionBasisPoints: true,
        currency: true,
        stripeConnectedAccountId: true,
        stripeAccountStatus: true,
        commissionPolicyVersion: true,
        commissionAcceptedBasisPoints: true,
      },
    });
    if (!restaurant) {
      throw refusal(
        404,
        'RESTAURANT_UNAVAILABLE',
        'This restaurant is not taking orders.',
      );
    }

    if (!isSupportedCurrency(restaurant.currency)) {
      throw refusal(
        404,
        'RESTAURANT_UNAVAILABLE',
        'This restaurant is not taking orders.',
      );
    }

    const [openingPeriods, dishes, settings] = await Promise.all([
      this.prisma.restaurantOpeningHours.findMany({
        where: { restaurantId: restaurant.id },
      }),
      // Only this restaurant's dishes, so another restaurant's dish looks like a missing one.
      this.prisma.menuItem.findMany({
        where: {
          restaurantId: restaurant.id,
          id: { in: dto.lines.map((line) => line.dishId) },
        },
      }),
      this.prisma.platformSettings.findUnique({ where: { id: 'default' } }),
    ]);

    // The restaurant's own rate first, then the platform's, then 10%.
    const commissionBasisPoints = effectiveCommissionBasisPoints(
      restaurant.commissionBasisPoints,
      settings?.commissionBasisPoints,
    );

    // With a real payment provider the restaurant must be able to be paid before anyone orders:
    // it has agreed to the commission it pays today, and its payout account is fully active.
    if (this.payments?.requiresPayoutReadyRestaurant) {
      const agreed =
        restaurant.commissionPolicyVersion === COMMISSION_POLICY_VERSION &&
        restaurant.commissionAcceptedBasisPoints === commissionBasisPoints;
      if (!agreed || !canReceiveTransfers(restaurant)) {
        throw refusal(
          404,
          'RESTAURANT_UNAVAILABLE',
          'This restaurant is not taking online orders yet.',
        );
      }
    }

    const now = new Date();
    const built = buildOrder({
      restaurant,
      openingPeriods,
      dishes,
      platform: {
        commissionBasisPoints,
        serviceFeeInPence: settings?.serviceFeeInPence ?? 0,
      },
      request: {
        fulfilment: dto.fulfilment,
        lines: dto.lines,
        deliveryPostcode: dto.deliveryPostcode,
      },
      now,
    });
    if (!built.ok) {
      throw refusal(
        statusForBuildFailure(built.code),
        built.code,
        built.message,
      );
    }

    return { built, restaurant };
  }

  // Sends the customer back to the same payment page for an order they have not paid for yet.
  // A hosted checkout lasts 30 minutes, so after 25 the customer starts again instead.
  async resumePayment(user: AuthenticatedUser, reference: string) {
    const order = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: { reference, customerId: user.id },
          select: {
            id: true,
            reference: true,
            status: true,
            totalInPence: true,
            currency: true,
            createdAt: true,
          },
        })
      : null;
    if (!order) throw new NotFoundException(ORDER_NOT_FOUND_MESSAGE);
    const open =
      order.status === OrderStatus.PENDING_PAYMENT &&
      this.payments?.mode === 'redirect' &&
      Date.now() - order.createdAt.getTime() < RESUME_WINDOW_MS;
    if (!open)
      throw refusal(
        409,
        'PAYMENT_WINDOW_CLOSED',
        PAYMENT_WINDOW_CLOSED_MESSAGE,
      );
    return this.startCheckout(user, order);
  }

  // The customer says the food arrived. Staff can then approve paying the restaurant.
  async confirmReceived(
    user: AuthenticatedUser,
    reference: string,
    ipAddress?: string,
  ) {
    const order = await this.ownOrder(user, reference);
    if (order.customerConfirmedAt) return this.findOne(user, reference);
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        status: OrderStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        payoutStatus: PayoutStatus.NOT_ELIGIBLE,
        problemReportedAt: null,
      },
      data: {
        customerConfirmedAt: new Date(),
        payoutStatus: PayoutStatus.ELIGIBLE,
      },
    });
    if (count !== 1)
      throw refusal(409, 'CANNOT_CONFIRM', CANNOT_CONFIRM_MESSAGE);
    await this.audit.record({
      actorId: user.id,
      action: 'order.received_confirmed',
      targetType: 'order',
      targetId: order.id,
      metadata: { reference: order.reference },
      ipAddress,
    });
    return this.findOne(user, reference);
  }

  // The customer reports a problem. The restaurant is not paid for the order until staff settle it.
  async reportProblem(
    user: AuthenticatedUser,
    reference: string,
    note: string,
    ipAddress?: string,
  ) {
    const order = await this.ownOrder(user, reference);
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: order.id,
        status: OrderStatus.COMPLETED,
        payoutStatus: {
          in: [PayoutStatus.NOT_ELIGIBLE, PayoutStatus.ELIGIBLE],
        },
      },
      data: {
        problemReportedAt: new Date(),
        problemNote: note,
        payoutStatus: PayoutStatus.NOT_ELIGIBLE,
      },
    });
    if (count !== 1) throw refusal(409, 'CANNOT_REPORT', CANNOT_REPORT_MESSAGE);
    await this.audit.record({
      actorId: user.id,
      action: 'order.problem_reported',
      targetType: 'order',
      targetId: order.id,
      metadata: { reference: order.reference },
      ipAddress,
    });
    return this.findOne(user, reference);
  }

  private async ownOrder(user: AuthenticatedUser, reference: string) {
    const order = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: { reference, customerId: user.id },
          select: { id: true, reference: true, customerConfirmedAt: true },
        })
      : null;
    if (!order) throw new NotFoundException(ORDER_NOT_FOUND_MESSAGE);
    return order;
  }

  // Only while the restaurant has not accepted it. An order still waiting for payment is left
  // alone, because the charge may be happening at this moment.
  async cancel(user: AuthenticatedUser, reference: string, ipAddress?: string) {
    const order = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: { reference, customerId: user.id },
          select: movableOrderSelect,
        })
      : null;
    if (!order) throw new NotFoundException(ORDER_NOT_FOUND_MESSAGE);

    const cancelled =
      order.status === OrderStatus.PLACED &&
      (await this.lifecycle.move(order, {
        to: OrderStatus.CANCELLED,
        actorId: user.id,
        ipAddress,
      }));
    if (!cancelled) throw refusal(409, 'CANNOT_CANCEL', CANNOT_CANCEL_MESSAGE);
    return this.findOne(user, reference);
  }

  // Someone else's order looks exactly like a missing one.
  async findOne(user: AuthenticatedUser, reference: string) {
    const row = isOrderReference(reference)
      ? await this.prisma.order.findFirst({
          where: { reference, customerId: user.id },
          select: customerOrderSelect,
        })
      : null;
    if (!row) throw new NotFoundException(ORDER_NOT_FOUND_MESSAGE);
    return toOrderView(row);
  }

  private async savePending(
    customerId: string,
    dto: PlaceOrderDto,
    order: BuiltOrder,
    restaurant: { id: string; name: string; currency: string },
    contact: { name: string; phone: string },
    paymentProvider: string,
  ): Promise<SavedOrder | { earlier: Attempt }> {
    const delivery = order.fulfilment === 'DELIVERY';

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.order.create({
          data: {
            reference: newOrderReference(),
            customerId,
            checkoutKey: dto.checkoutKey,
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            currency: restaurant.currency,
            restaurantEarningsInPence: order.totals.restaurantEarningsInPence,
            status: OrderStatus.PENDING_PAYMENT,
            paymentStatus: PaymentStatus.PENDING,
            paymentProvider,
            fulfilment: order.fulfilment,
            customerName: contact.name,
            customerPhone: contact.phone,
            deliveryAddressLine: delivery ? dto.deliveryAddressLine : null,
            deliveryCity: delivery ? (dto.deliveryCity ?? null) : null,
            deliveryPostcode: order.deliveryPostcode,
            note: dto.note ?? null,
            subtotalInPence: order.totals.subtotalInPence,
            deliveryFeeInPence: order.totals.deliveryFeeInPence,
            serviceFeeInPence: order.totals.serviceFeeInPence,
            totalInPence: order.totals.totalInPence,
            commissionBasisPoints: order.commissionBasisPoints,
            commissionInPence: order.totals.commissionInPence,
            items: { create: order.lines },
          },
          select: { id: true, reference: true },
        });
      } catch (error) {
        if (!isDuplicate(error)) throw error;
        // Either this checkout key or the random reference is already taken.
        const earlier = await this.findAttempt(customerId, dto.checkoutKey);
        if (earlier) return { earlier };
        if (attempt >= REFERENCE_ATTEMPTS) throw error;
      }
    }
  }

  private async markPlaced(
    actorId: string,
    saved: SavedOrder,
    paymentReference: string,
    prepTimeMinutes: number,
    totalInPence: number,
    ipAddress?: string,
  ) {
    const placedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: saved.id, status: OrderStatus.PENDING_PAYMENT },
        data: {
          status: OrderStatus.PLACED,
          paymentStatus: PaymentStatus.PAID,
          paymentReference,
          placedAt,
          ...orderDeadlines(placedAt, prepTimeMinutes),
        },
      });
      if (count !== 1)
        throw new Error('The order changed while it was being paid for.');
      await this.audit.record(
        {
          actorId,
          action: 'order.placed',
          targetType: 'order',
          targetId: saved.id,
          metadata: { reference: saved.reference, totalInPence },
          ipAddress,
        },
        tx,
      );
    });
  }

  private async markFailed(
    actorId: string,
    saved: SavedOrder,
    reason: string,
    ipAddress?: string,
  ) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.order.updateMany({
          where: { id: saved.id, status: OrderStatus.PENDING_PAYMENT },
          data: {
            status: OrderStatus.CANCELLED,
            paymentStatus: PaymentStatus.FAILED,
          },
        });
        await this.audit.record(
          {
            actorId,
            action: 'order.payment_failed',
            targetType: 'order',
            targetId: saved.id,
            metadata: { reference: saved.reference, reason },
            ipAddress,
          },
          tx,
        );
      });
    } catch (error) {
      // The customer still needs to hear why the payment failed.
      this.logger.error(
        `Could not mark order ${saved.reference} as payment failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  // The money was taken but the order could not be saved: give it back. Always throws.
  private async undoPayment(
    payments: PaymentProvider,
    saved: SavedOrder,
    paymentReference: string,
    amountInPence: number,
  ): Promise<never> {
    let refunded = false;
    try {
      refunded = (await payments.refund({ paymentReference, amountInPence }))
        .ok;
    } catch {
      refunded = false;
    }

    try {
      // PLACED is included in case the first save did reach the database before the error.
      await this.prisma.order.updateMany({
        where: {
          id: saved.id,
          status: { in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PLACED] },
        },
        data: refunded
          ? {
              status: OrderStatus.CANCELLED,
              paymentStatus: PaymentStatus.REFUNDED,
              paymentReference,
            }
          : { paymentReference },
      });
    } catch {
      this.logger.error(
        `Could not record the outcome for order ${saved.reference}`,
      );
    }

    if (!refunded) {
      this.logger.error(
        `REFUND FAILED for order ${saved.reference}, payment ${paymentReference}. Refund it by hand.`,
      );
      throw refusal(500, 'ORDER_NOT_REFUNDED', ORDER_NOT_REFUNDED_MESSAGE);
    }
    throw refusal(500, 'ORDER_NOT_SAVED', ORDER_NOT_SAVED_MESSAGE);
  }
}
