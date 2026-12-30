import { describe, expect, it } from 'vitest';
import { payoutBlockers, type PayoutCheckInput } from './payout-rules.js';

const ready: PayoutCheckInput = {
  status: 'COMPLETED',
  paymentStatus: 'PAID',
  payoutStatus: 'ELIGIBLE',
  problemReportedAt: null,
  restaurantEarningsInPence: 1620,
  currency: 'GBP',
  hasSuccessfulPayment: true,
  restaurant: {
    ownerId: 'owner',
    stripeConnectedAccountId: 'acct_1',
    stripeAccountStatus: 'ACTIVE',
  },
  approverId: 'admin',
};

describe('payoutBlockers', () => {
  it('lets a completed, paid, eligible order with a ready restaurant through', () => {
    expect(payoutBlockers(ready)).toEqual([]);
  });

  it.each([
    ['not completed', { status: 'PREPARING' }, 'ORDER_NOT_COMPLETED'],
    ['not paid', { paymentStatus: 'REFUNDED' }, 'NOT_PAID'],
    ['no payment record', { hasSuccessfulPayment: false }, 'NO_PAYMENT_RECORD'],
    [
      'customer has not confirmed and 48 hours have not passed',
      { payoutStatus: 'NOT_ELIGIBLE' },
      'NOT_ELIGIBLE',
    ],
    ['cancelled', { payoutStatus: 'CANCELLED' }, 'NOT_ELIGIBLE'],
    ['a problem is open', { problemReportedAt: new Date() }, 'PROBLEM_OPEN'],
    ['nothing to pay', { restaurantEarningsInPence: 0 }, 'NOTHING_TO_PAY'],
    [
      'a fractional amount',
      { restaurantEarningsInPence: 10.5 },
      'NOTHING_TO_PAY',
    ],
    ['an unsupported currency', { currency: 'USD' }, 'UNSUPPORTED_CURRENCY'],
  ])('refuses when %s', (_name, change, code) => {
    expect(payoutBlockers({ ...ready, ...change })).toContain(code);
  });

  it.each([
    [
      'no Stripe account',
      { stripeConnectedAccountId: null, stripeAccountStatus: 'NOT_STARTED' },
    ],
    ['onboarding unfinished', { stripeAccountStatus: 'PENDING' }],
    ['restricted', { stripeAccountStatus: 'RESTRICTED' }],
    ['rejected', { stripeAccountStatus: 'REJECTED' }],
  ])('refuses when the restaurant has %s', (_name, change) => {
    const result = payoutBlockers({
      ...ready,
      restaurant: { ...ready.restaurant, ...change },
    });
    expect(result).toContain('ACCOUNT_NOT_READY');
  });

  it('never lets an administrator approve a payout to their own restaurant', () => {
    expect(payoutBlockers({ ...ready, approverId: 'owner' })).toContain(
      'SELF_APPROVAL',
    );
  });

  it('says an order already paid out is finished, and nothing else', () => {
    expect(payoutBlockers({ ...ready, payoutStatus: 'TRANSFERRED' })).toEqual([
      'ALREADY_TRANSFERRED',
    ]);
  });

  it('allows trying again after a failure, and carrying on an approved one', () => {
    expect(payoutBlockers({ ...ready, payoutStatus: 'FAILED' })).toEqual([]);
    expect(payoutBlockers({ ...ready, payoutStatus: 'APPROVED' })).toEqual([]);
  });
});

describe('disputes', () => {
  it('blocks a payout while open or once lost, but not once won', () => {
    const blockers = (disputeStatus: string) =>
      payoutBlockers({ ...ready, disputeStatus });
    expect(blockers('OPEN')).toEqual(['DISPUTE_OPEN']);
    expect(blockers('LOST')).toEqual(['DISPUTE_LOST']);
    expect(blockers('WON')).toEqual([]);
  });
});
