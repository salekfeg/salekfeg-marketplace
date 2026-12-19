import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { accountStatusFrom } from '../connect-gateway.js';
import { StripeConnectGateway } from './stripe-connect.gateway.js';

function fakeStripe(account: unknown = {}) {
  const create = vi.fn(async (..._args: unknown[]) => ({ id: 'acct_v2_1' }));
  const retrieve = vi.fn(async () => account);
  const linkCreate = vi.fn(async () => ({
    url: 'https://connect.stripe.test/link',
  }));
  const client = {
    v2: {
      core: {
        accounts: { create, retrieve },
        accountLinks: { create: linkCreate },
      },
    },
  } as unknown as Stripe;
  return {
    gateway: new StripeConnectGateway('sk_test_x', client),
    create,
    retrieve,
    linkCreate,
  };
}

const entry = (awaiting: string, status: string) => ({
  awaiting_action_from: awaiting,
  minimum_deadline: { status },
});
const caps = (transfers: string, payouts?: string) => ({
  configuration: {
    recipient: {
      capabilities: {
        stripe_balance: {
          stripe_transfers: { status: transfers, status_details: [] },
          ...(payouts
            ? { payouts: { status: payouts, status_details: [] } }
            : {}),
        },
      },
    },
  },
});

describe('StripeConnectGateway', () => {
  it('creates an Accounts v2 recipient account the way Stripe describes', async () => {
    const { gateway, create } = fakeStripe();
    const result = await gateway.createAccount({
      restaurantId: 'r1',
      country: 'GB',
      email: 'owner@example.com',
      businessName: 'Mama Put',
    });
    expect(result.accountId).toBe('acct_v2_1');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        display_name: 'Mama Put',
        contact_email: 'owner@example.com',
        identity: { country: 'GB' },
        dashboard: 'express',
        defaults: {
          responsibilities: {
            fees_collector: 'application',
            losses_collector: 'application',
          },
        },
        configuration: {
          merchant: { capabilities: { card_payments: { requested: true } } },
          recipient: {
            capabilities: {
              stripe_balance: { stripe_transfers: { requested: true } },
            },
          },
        },
        metadata: { restaurantId: 'r1' },
      }),
      { idempotencyKey: 'connect-account-v2-merchant-r1' },
    );
  });

  it('asks Stripe for a hosted onboarding link with both return addresses', async () => {
    const { gateway, linkCreate } = fakeStripe();
    const link = await gateway.createOnboardingLink({
      accountId: 'acct_v2_1',
      returnUrl: 'https://x.test/return',
      refreshUrl: 'https://x.test/refresh',
    });
    expect(link.url).toBe('https://connect.stripe.test/link');
    expect(linkCreate).toHaveBeenCalledWith({
      account: 'acct_v2_1',
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: 'https://x.test/refresh',
          return_url: 'https://x.test/return',
        },
      },
    });
  });

  it('reads a ready account as ACTIVE', async () => {
    const { gateway } = fakeStripe({
      ...caps('active', 'active'),
      requirements: { entries: [] },
    });
    expect(
      accountStatusFrom(await gateway.retrieveAccount('acct_v2_1')).status,
    ).toBe('ACTIVE');
  });

  it('reads an account with information still due from the restaurant as PENDING', async () => {
    const { gateway } = fakeStripe({
      ...caps('pending'),
      requirements: { entries: [entry('user', 'currently_due')] },
    });
    expect(
      accountStatusFrom(await gateway.retrieveAccount('acct_v2_1')).status,
    ).toBe('PENDING');
  });

  it('does not treat things Stripe is checking, or due later, as the restaurant being unfinished', async () => {
    const { gateway } = fakeStripe({
      ...caps('pending'),
      requirements: {
        entries: [
          entry('stripe', 'currently_due'),
          entry('user', 'eventually_due'),
        ],
      },
    });
    const facts = await gateway.retrieveAccount('acct_v2_1');
    expect(facts.requirementsDue).toBe(false);
    expect(accountStatusFrom(facts).status).toBe('RESTRICTED');
  });

  it('reads a payouts capability that is not active as not ready', async () => {
    const { gateway } = fakeStripe({
      ...caps('active', 'restricted'),
      requirements: { entries: [] },
    });
    expect(
      accountStatusFrom(await gateway.retrieveAccount('acct_v2_1')).status,
    ).not.toBe('ACTIVE');
  });

  it('reads a rejected capability as REJECTED', async () => {
    const rejected = caps('rejected');
    (
      rejected.configuration.recipient.capabilities.stripe_balance
        .stripe_transfers.status_details as unknown[]
    ).push({
      code: 'rejected_fraud',
    });
    const { gateway } = fakeStripe({
      ...rejected,
      requirements: { entries: [] },
    });
    expect(
      accountStatusFrom(await gateway.retrieveAccount('acct_v2_1')).status,
    ).toBe('REJECTED');
  });

  it('requests both capabilities Stripe requires and nothing that moves checkout to the restaurant', async () => {
    const { gateway, create } = fakeStripe();
    await gateway.createAccount({
      restaurantId: 'r1',
      country: 'GB',
      email: 'owner@example.com',
      businessName: 'Mama Put',
    });
    const [payload] = create.mock.calls[0] as unknown as [Record<string, any>];
    expect(payload.configuration.merchant.capabilities).toEqual({
      card_payments: { requested: true },
    });
    expect(payload.configuration.recipient.capabilities.stripe_balance).toEqual(
      {
        stripe_transfers: { requested: true },
      },
    );
    // Salekfeg stays responsible for fees and losses, because it takes the customer's payment.
    expect(payload.defaults.responsibilities).toEqual({
      fees_collector: 'application',
      losses_collector: 'application',
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /on_behalf_of|transfer_data|application_fee/,
    );
  });

  it('uses a new idempotency key, so the changed request is not mixed up with the old one', async () => {
    const { gateway, create } = fakeStripe();
    await gateway.createAccount({
      restaurantId: 'r9',
      country: 'GB',
      email: 'a@b.c',
      businessName: 'X',
    });
    const options = create.mock.calls[0]?.[1] as { idempotencyKey: string };
    expect(options.idempotencyKey).toBe('connect-account-v2-merchant-r9');
    expect(options.idempotencyKey).not.toBe('connect-account-v2-r9');
  });

  it('decides transfer eligibility from stripe_transfers, never from card_payments', async () => {
    const withCardPayments = (transfers: string, cardPayments: string) => ({
      ...caps(transfers, 'active'),
      configuration: {
        ...caps(transfers, 'active').configuration,
        merchant: {
          capabilities: {
            card_payments: { status: cardPayments, status_details: [] },
          },
        },
      },
      requirements: { entries: [] },
    });

    // card_payments is active, but transfers is not: NOT eligible.
    const notYet = await fakeStripe(
      withCardPayments('pending', 'active'),
    ).gateway.retrieveAccount('a');
    expect(notYet.transfersActive).toBe(false);
    expect(accountStatusFrom(notYet).status).not.toBe('ACTIVE');

    // transfers is active while card_payments is still being checked: eligible.
    const ready = await fakeStripe(
      withCardPayments('active', 'pending'),
    ).gateway.retrieveAccount('a');
    expect(ready.transfersActive).toBe(true);
    expect(accountStatusFrom(ready).status).toBe('ACTIVE');
  });
});
