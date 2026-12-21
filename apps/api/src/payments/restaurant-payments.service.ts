import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { CommissionPolicyService } from '../my-restaurant/commission-policy.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  accountStatusFrom,
  CONNECT_GATEWAY,
  isSupportedCountry,
  type ConnectGateway,
} from './connect-gateway.js';

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

export const NO_PAYMENTS_RESTAURANT_MESSAGE =
  'You do not have a restaurant yet.';

const select = {
  id: true,
  name: true,
  status: true,
  country: true,
  stripeConnectedAccountId: true,
  stripeAccountStatus: true,
  stripeOnboardingCompleted: true,
} as const;

@Injectable()
export class RestaurantPaymentsService {
  private readonly logger = new Logger('RestaurantPayments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly policy: CommissionPolicyService,
    @Inject(CONNECT_GATEWAY) private readonly gateway: ConnectGateway | null,
  ) {}

  // What is stored. It never contains the Stripe account id or anything Stripe collects.
  async get(user: AuthenticatedUser) {
    const restaurant = await this.find(user.id);
    return this.view(restaurant, await this.policy.get(user));
  }

  // Asks Stripe where the restaurant's onboarding stands and saves the answer.
  async refresh(user: AuthenticatedUser) {
    const gateway = this.requireGateway();
    const restaurant = await this.find(user.id);
    if (!restaurant.stripeConnectedAccountId) {
      throw refusal(
        409,
        'ONBOARDING_NOT_STARTED',
        'Payout setup has not been started yet.',
      );
    }
    const facts = await this.callStripe(() =>
      gateway.retrieveAccount(restaurant.stripeConnectedAccountId!),
    );
    const next = accountStatusFrom(facts);

    if (
      next.status !== restaurant.stripeAccountStatus ||
      next.onboardingCompleted !== restaurant.stripeOnboardingCompleted
    ) {
      await this.prisma.$transaction(async (tx) => {
        await tx.restaurant.update({
          where: { id: restaurant.id },
          data: {
            stripeAccountStatus: next.status,
            stripeOnboardingCompleted: next.onboardingCompleted,
          },
        });
        await this.audit.record(
          {
            actorId: user.id,
            action: 'restaurant.stripe_status_changed',
            targetType: 'restaurant',
            targetId: restaurant.id,
            metadata: { from: restaurant.stripeAccountStatus, to: next.status },
          },
          tx,
        );
      });
    }
    return this.get(user);
  }

  // Used when Stripe tells us an account changed. Looks the restaurant up by its account id.
  async syncAccount(accountId: string): Promise<boolean> {
    const gateway = this.requireGateway();
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { stripeConnectedAccountId: accountId },
      select: {
        id: true,
        stripeAccountStatus: true,
        stripeOnboardingCompleted: true,
      },
    });
    if (!restaurant) return false;
    const next = accountStatusFrom(
      await this.callStripe(() => gateway.retrieveAccount(accountId)),
    );
    if (
      next.status !== restaurant.stripeAccountStatus ||
      next.onboardingCompleted !== restaurant.stripeOnboardingCompleted
    ) {
      await this.prisma.$transaction(async (tx) => {
        await tx.restaurant.update({
          where: { id: restaurant.id },
          data: {
            stripeAccountStatus: next.status,
            stripeOnboardingCompleted: next.onboardingCompleted,
          },
        });
        await this.audit.record(
          {
            actorId: null,
            action: 'restaurant.stripe_status_changed',
            targetType: 'restaurant',
            targetId: restaurant.id,
            metadata: {
              from: restaurant.stripeAccountStatus,
              to: next.status,
              by: 'webhook',
            },
          },
          tx,
        );
      });
    }
    return true;
  }

  // Returns a Stripe page where the restaurant enters its identity and bank details.
  async startOnboarding(user: AuthenticatedUser) {
    const gateway = this.requireGateway();
    const restaurant = await this.find(user.id);

    if (restaurant.status !== ListingStatus.APPROVED) {
      throw refusal(
        409,
        'NOT_APPROVED',
        'Your restaurant must be approved before payout setup.',
      );
    }
    if (!isSupportedCountry(restaurant.country)) {
      throw refusal(
        409,
        'COUNTRY_NOT_SUPPORTED',
        'Payouts are not available in your country yet.',
      );
    }
    if (!(await this.policy.get(user)).accepted) {
      throw refusal(
        409,
        'COMMISSION_NOT_ACCEPTED',
        'Please agree to the commission terms first.',
      );
    }

    let accountId = restaurant.stripeConnectedAccountId;
    if (!accountId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { email: true },
      });
      const created = await this.callStripe(() =>
        gateway.createAccount({
          restaurantId: restaurant.id,
          country: restaurant.country,
          email: owner?.email ?? '',
          businessName: restaurant.name,
        }),
      );
      // Saved only if nobody saved one first. A second click reuses the first account.
      const { count } = await this.prisma.restaurant.updateMany({
        where: { id: restaurant.id, stripeConnectedAccountId: null },
        data: {
          stripeConnectedAccountId: created.accountId,
          stripeAccountStatus: 'PENDING',
        },
      });
      if (count === 1) {
        await this.audit.record({
          actorId: user.id,
          action: 'restaurant.stripe_account_created',
          targetType: 'restaurant',
          targetId: restaurant.id,
          metadata: {},
        });
      }
      accountId = (await this.find(user.id)).stripeConnectedAccountId!;
    }

    const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
    const page = `${origin}/dashboard/restaurant/payments`;
    const link = await this.callStripe(() =>
      gateway.createOnboardingLink({
        accountId: accountId!,
        returnUrl: `${page}?stripe=return`,
        refreshUrl: `${page}?stripe=refresh`,
      }),
    );
    return { url: link.url };
  }

  private requireGateway(): ConnectGateway {
    if (!this.gateway) {
      throw refusal(
        503,
        'PAYMENTS_NOT_CONFIGURED',
        'Payout setup is not available right now.',
      );
    }
    return this.gateway;
  }

  private async callStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.error(
        'Stripe call failed',
        error instanceof Error ? error.message : String(error),
      );
      throw refusal(
        502,
        'STRIPE_UNAVAILABLE',
        'We could not reach our payment partner. Please try again.',
      );
    }
  }

  private async find(userId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select,
    });
    if (!restaurant)
      throw new NotFoundException(NO_PAYMENTS_RESTAURANT_MESSAGE);
    return restaurant;
  }

  private view(
    restaurant: Awaited<ReturnType<RestaurantPaymentsService['find']>>,
    commission: Awaited<ReturnType<CommissionPolicyService['get']>>,
  ) {
    return {
      available: this.gateway !== null,
      country: restaurant.country,
      countrySupported: isSupportedCountry(restaurant.country),
      approved: restaurant.status === ListingStatus.APPROVED,
      started: restaurant.stripeConnectedAccountId !== null,
      stripeStatus: restaurant.stripeAccountStatus,
      onboardingCompleted: restaurant.stripeOnboardingCompleted,
      canReceivePayouts:
        restaurant.stripeConnectedAccountId !== null &&
        restaurant.stripeAccountStatus === 'ACTIVE',
      commission,
    };
  }
}
