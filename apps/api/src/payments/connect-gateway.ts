import type { StripeAccountStatus } from '../generated/prisma/client.js';

// Everything Salekfeg needs from a payment provider's "connected accounts" feature, in our own
// words. Stripe is one implementation of it. The rest of the app never imports Stripe directly.
export const CONNECT_GATEWAY = Symbol('CONNECT_GATEWAY');

// Countries we have decided to support. A restaurant in any other country cannot be onboarded.
export const SUPPORTED_RESTAURANT_COUNTRIES = ['GB'] as const;

export const isSupportedCountry = (value: string) =>
  (SUPPORTED_RESTAURANT_COUNTRIES as readonly string[]).includes(value);

// The facts about a connected account that we use. Nothing about identity or banking.
export interface ConnectedAccountFacts {
  transfersActive: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  requirementsDue: boolean;
  disabledReason: string | null;
}

export interface ConnectGateway {
  createAccount(input: {
    restaurantId: string;
    country: string;
    email: string;
    businessName: string;
  }): Promise<{ accountId: string }>;
  createOnboardingLink(input: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }): Promise<{ url: string }>;
  retrieveAccount(accountId: string): Promise<ConnectedAccountFacts>;
}

// Turns the provider's facts into one of our statuses. A restaurant may receive transfers only
// when this says ACTIVE.
export function accountStatusFrom(facts: ConnectedAccountFacts): {
  status: StripeAccountStatus;
  onboardingCompleted: boolean;
} {
  if (facts.disabledReason?.startsWith('rejected')) {
    return { status: 'REJECTED', onboardingCompleted: false };
  }
  if (
    facts.transfersActive &&
    facts.payoutsEnabled &&
    facts.detailsSubmitted &&
    !facts.requirementsDue &&
    !facts.disabledReason
  ) {
    return { status: 'ACTIVE', onboardingCompleted: true };
  }
  if (facts.detailsSubmitted) {
    return { status: 'RESTRICTED', onboardingCompleted: true };
  }
  return { status: 'PENDING', onboardingCompleted: false };
}

export const canReceiveTransfers = (restaurant: {
  stripeConnectedAccountId: string | null;
  stripeAccountStatus: StripeAccountStatus;
}) =>
  restaurant.stripeConnectedAccountId !== null &&
  restaurant.stripeAccountStatus === 'ACTIVE';
