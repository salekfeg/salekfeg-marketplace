import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Equals } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  accountStatusFrom,
  CONNECT_GATEWAY,
  type ConnectGateway,
} from './connect-gateway.js';

const refusal = (status: number, code: string, message: string) =>
  new HttpException({ error: code, message }, status);

const select = {
  id: true,
  userId: true,
  displayName: true,
  status: true,
  stripeConnectedAccountId: true,
  stripeAccountStatus: true,
  stripeOnboardingCompleted: true,
  commissionAcceptedAt: true,
} as const;

// Stripe payout setup for home visit chefs. It mirrors the restaurant one; the launch is UK only.
@Injectable()
export class ChefPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(CONNECT_GATEWAY) private readonly gateway: ConnectGateway | null,
  ) {}

  // Never contains the Stripe account id.
  async get(user: AuthenticatedUser) {
    const chef = await this.find(user.id);
    return {
      available: this.gateway !== null,
      approved: chef.status === 'APPROVED',
      started: chef.stripeConnectedAccountId !== null,
      stripeStatus: chef.stripeAccountStatus,
      canReceivePayouts: chef.stripeAccountStatus === 'ACTIVE',
      commissionAccepted: chef.commissionAcceptedAt !== null,
    };
  }

  async startOnboarding(user: AuthenticatedUser) {
    const gateway = this.requireGateway();
    const chef = await this.find(user.id);
    if (chef.status !== 'APPROVED') {
      throw refusal(
        409,
        'NOT_APPROVED',
        'Your profile must be approved first.',
      );
    }
    if (!chef.commissionAcceptedAt) {
      await this.prisma.chefProfile.update({
        where: { id: chef.id },
        data: { commissionAcceptedAt: new Date() },
      });
      await this.record(user.id, 'chef.commission_accepted', chef.id);
    }
    let accountId = chef.stripeConnectedAccountId;
    if (!accountId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { email: true },
      });
      const created = await this.callStripe(() =>
        gateway.createAccount({
          restaurantId: chef.id, // the gateway only uses it as a unique reference
          country: 'GB',
          email: owner?.email ?? '',
          businessName: chef.displayName,
        }),
      );
      // Saved only if nobody saved one first.
      await this.prisma.chefProfile.updateMany({
        where: { id: chef.id, stripeConnectedAccountId: null },
        data: {
          stripeConnectedAccountId: created.accountId,
          stripeAccountStatus: 'PENDING',
        },
      });
      await this.record(user.id, 'chef.stripe_account_created', chef.id);
      accountId = (await this.find(user.id)).stripeConnectedAccountId!;
    }
    const page = `${process.env.WEB_ORIGIN ?? 'http://localhost:3000'}/dashboard/chef/payments`;
    const link = await this.callStripe(() =>
      gateway.createOnboardingLink({
        accountId: accountId,
        returnUrl: `${page}?stripe=return`,
        refreshUrl: `${page}?stripe=refresh`,
      }),
    );
    return { url: link.url };
  }

  async refresh(user: AuthenticatedUser) {
    const chef = await this.find(user.id);
    if (!chef.stripeConnectedAccountId) {
      throw refusal(409, 'ONBOARDING_NOT_STARTED', 'Start payout setup first.');
    }
    await this.syncAccount(chef.stripeConnectedAccountId);
    return this.get(user);
  }

  // Also used when Stripe tells us an account changed.
  async syncAccount(accountId: string): Promise<boolean> {
    const gateway = this.requireGateway();
    const chef = await this.prisma.chefProfile.findUnique({
      where: { stripeConnectedAccountId: accountId },
      select,
    });
    if (!chef) return false;
    const next = accountStatusFrom(
      await this.callStripe(() => gateway.retrieveAccount(accountId)),
    );
    await this.prisma.chefProfile.update({
      where: { id: chef.id },
      data: {
        stripeAccountStatus: next.status,
        stripeOnboardingCompleted: next.onboardingCompleted,
      },
    });
    return true;
  }

  private async find(userId: string) {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select,
    });
    if (!chef) throw new NotFoundException('You have no chef profile.');
    return chef;
  }

  private record(actorId: string, action: string, targetId: string) {
    return this.audit.record({
      actorId,
      action,
      targetType: 'chef_profile',
      targetId,
      metadata: {},
    });
  }

  private requireGateway(): ConnectGateway {
    if (!this.gateway) {
      throw refusal(
        503,
        'PAYMENTS_NOT_CONFIGURED',
        'Payout setup is not available.',
      );
    }
    return this.gateway;
  }

  private async callStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch {
      throw refusal(
        502,
        'STRIPE_UNAVAILABLE',
        'We could not reach Stripe. Try again.',
      );
    }
  }
}

class StartDto {
  @Equals(true)
  acceptCommission!: boolean;
}

@Controller('me/chef/payments')
@UseGuards(SessionAuthGuard)
export class ChefPaymentsController {
  constructor(private readonly payments: ChefPaymentsService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.get(user);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@CurrentUser() user: AuthenticatedUser) {
    return this.payments.refresh(user);
  }

  @Post('onboarding')
  @HttpCode(200)
  start(@CurrentUser() user: AuthenticatedUser, @Body() _dto: StartDto) {
    return this.payments.startOnboarding(user);
  }
}
