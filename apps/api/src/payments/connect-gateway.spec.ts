import { describe, expect, it } from 'vitest';
import {
  accountStatusFrom,
  canReceiveTransfers,
  isSupportedCountry,
  type ConnectedAccountFacts,
} from './connect-gateway.js';

const ready: ConnectedAccountFacts = {
  transfersActive: true,
  payoutsEnabled: true,
  detailsSubmitted: true,
  requirementsDue: false,
  disabledReason: null,
};

describe('accountStatusFrom', () => {
  it('is ACTIVE only when everything is ready', () => {
    expect(accountStatusFrom(ready)).toEqual({
      status: 'ACTIVE',
      onboardingCompleted: true,
    });
  });
  it.each([
    ['transfers not active', { transfersActive: false }],
    ['payouts off', { payoutsEnabled: false }],
    ['information still due', { requirementsDue: true }],
    [
      'disabled for another reason',
      { disabledReason: 'requirements.past_due' },
    ],
  ])('is not ACTIVE when %s', (_name, change) => {
    const result = accountStatusFrom({ ...ready, ...change });
    expect(result.status).not.toBe('ACTIVE');
    expect(result.status).toBe('RESTRICTED');
  });
  it('is PENDING until the details are submitted', () => {
    const result = accountStatusFrom({
      ...ready,
      detailsSubmitted: false,
      transfersActive: false,
      payoutsEnabled: false,
      requirementsDue: true,
    });
    expect(result).toEqual({ status: 'PENDING', onboardingCompleted: false });
  });
  it('is REJECTED when Stripe rejected the account', () => {
    expect(
      accountStatusFrom({ ...ready, disabledReason: 'rejected.fraud' }).status,
    ).toBe('REJECTED');
  });
});

describe('canReceiveTransfers', () => {
  it('needs an account id and an ACTIVE status', () => {
    expect(
      canReceiveTransfers({
        stripeConnectedAccountId: 'acct_1',
        stripeAccountStatus: 'ACTIVE',
      }),
    ).toBe(true);
    expect(
      canReceiveTransfers({
        stripeConnectedAccountId: null,
        stripeAccountStatus: 'ACTIVE',
      }),
    ).toBe(false);
    expect(
      canReceiveTransfers({
        stripeConnectedAccountId: 'acct_1',
        stripeAccountStatus: 'PENDING',
      }),
    ).toBe(false);
  });
});

describe('isSupportedCountry', () => {
  it('supports GB only for now', () => {
    expect(isSupportedCountry('GB')).toBe(true);
    expect(isSupportedCountry('NG')).toBe(false);
  });
});
