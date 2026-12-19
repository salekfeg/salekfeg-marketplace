import Stripe from 'stripe';
import type {
  ConnectedAccountFacts,
  ConnectGateway,
} from '../connect-gateway.js';

// The only file that talks to Stripe about connected accounts. It uses Stripe's Accounts v2,
// which Stripe requires for new Connect platforms. The secret key comes from the environment and
// is never sent to the browser or written to a log.
export class StripeConnectGateway implements ConnectGateway {
  private readonly stripe: Stripe;

  // A test can pass its own Stripe client. Real use passes only the key.
  constructor(secretKey: string, client?: Stripe) {
    this.stripe = client ?? new Stripe(secretKey);
  }

  async createAccount(input: {
    restaurantId: string;
    country: string;
    email: string;
    businessName: string;
  }) {
    const account = await this.stripe.v2.core.accounts.create(
      {
        display_name: input.businessName,
        contact_email: input.email,
        identity: { country: input.country },
        dashboard: 'express', // Stripe's hosted dashboard for the restaurant
        defaults: {
          // Salekfeg takes the customer's payment, so Salekfeg carries the fees and the losses.
          responsibilities: {
            fees_collector: 'application',
            losses_collector: 'application',
          },
        },
        configuration: {
          // Stripe requires this next to stripe_transfers for a connected account in the same
          // country as the platform. It only lets the account hold card payments as a merchant.
          // Salekfeg never uses it: every customer charge is created on Salekfeg's own account,
          // and restaurants are only paid by transfer.
          merchant: { capabilities: { card_payments: { requested: true } } },
          // This is what lets Salekfeg send the restaurant its earnings. Eligibility for payouts
          // is decided by this capability alone.
          recipient: {
            capabilities: {
              stripe_balance: { stripe_transfers: { requested: true } },
            },
          },
        },
        metadata: { restaurantId: input.restaurantId },
      },
      // Pressing the button twice creates one account, not two.
      { idempotencyKey: `connect-account-v2-merchant-${input.restaurantId}` },
    );
    return { accountId: account.id };
  }

  async createOnboardingLink(input: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }) {
    const link = await this.stripe.v2.core.accountLinks.create({
      account: input.accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: input.refreshUrl,
          return_url: input.returnUrl,
        },
      },
    });
    return { url: link.url };
  }

  async retrieveAccount(accountId: string): Promise<ConnectedAccountFacts> {
    const account = await this.stripe.v2.core.accounts.retrieve(accountId, {
      include: ['configuration.recipient', 'requirements'],
    });

    const balance =
      account.configuration?.recipient?.capabilities?.stripe_balance;
    const transfers = balance?.stripe_transfers;
    const payouts = balance?.payouts;

    // What the restaurant still has to do, as opposed to what Stripe is checking.
    const dueFromRestaurant = (account.requirements?.entries ?? []).some(
      (entry) =>
        entry.awaiting_action_from === 'user' &&
        (entry.minimum_deadline.status === 'currently_due' ||
          entry.minimum_deadline.status === 'past_due'),
    );

    // The reason a capability is stuck, so a rejection can be told apart from "still checking".
    const stuck = [transfers, payouts].find(
      (c) => c && c.status !== 'active' && c.status !== 'pending',
    );
    const reason =
      stuck?.status_details?.[0]?.code ?? (account.closed ? 'closed' : null);

    return {
      transfersActive: transfers?.status === 'active',
      // If Stripe reports a payouts capability it must be active. If it does not report one,
      // transfers into the restaurant's Stripe balance are what we depend on.
      payoutsEnabled: payouts ? payouts.status === 'active' : true,
      detailsSubmitted: !dueFromRestaurant,
      requirementsDue: dueFromRestaurant,
      disabledReason: reason,
    };
  }
}
