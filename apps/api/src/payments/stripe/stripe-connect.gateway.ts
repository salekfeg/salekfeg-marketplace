import Stripe from 'stripe';
import type {
  ConnectedAccountFacts,
  ConnectGateway,
} from '../connect-gateway.js';

// The only file that talks to Stripe about connected accounts. The secret key comes from the
// environment and is never sent to the browser or written to a log.
export class StripeConnectGateway implements ConnectGateway {
  private readonly stripe: Stripe;

  constructor(secretKey: string) {
    this.stripe = new Stripe(secretKey);
  }

  async createAccount(input: {
    restaurantId: string;
    country: string;
    email: string;
    businessName: string;
  }) {
    const account = await this.stripe.accounts.create(
      {
        type: 'express', // Stripe's hosted onboarding and dashboard
        country: input.country,
        email: input.email,
        // The restaurant only ever receives transfers from us. We take the customer's payment.
        capabilities: { transfers: { requested: true } },
        business_profile: { name: input.businessName },
        metadata: { restaurantId: input.restaurantId },
      },
      // Pressing the button twice creates one account, not two.
      { idempotencyKey: `connect-account-${input.restaurantId}` },
    );
    return { accountId: account.id };
  }

  async createOnboardingLink(input: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }) {
    const link = await this.stripe.accountLinks.create({
      account: input.accountId,
      type: 'account_onboarding',
      return_url: input.returnUrl,
      refresh_url: input.refreshUrl,
    });
    return { url: link.url };
  }

  async retrieveAccount(accountId: string): Promise<ConnectedAccountFacts> {
    const account = await this.stripe.accounts.retrieve(accountId);
    const requirements = account.requirements;
    return {
      transfersActive: account.capabilities?.transfers === 'active',
      payoutsEnabled: account.payouts_enabled === true,
      detailsSubmitted: account.details_submitted === true,
      requirementsDue:
        (requirements?.currently_due?.length ?? 0) > 0 ||
        (requirements?.past_due?.length ?? 0) > 0,
      disabledReason: requirements?.disabled_reason ?? null,
    };
  }
}
