// Every payment goes through this one interface, so the order code never depends on a particular
// provider. Card details never reach our server: the customer's browser gets a one-time token from
// the provider and only that token is sent to us. That keeps us out of the strictest card-security rules.

export const PAYMENT_PROVIDER = 'PAYMENT_PROVIDER';

export interface ChargeRequest {
  // Whole pence, at least 1.
  amountInPence: number;
  // Also the idempotency key: charging the same order twice must never charge twice.
  orderReference: string;
  // The provider's one-time token for the customer's payment method.
  paymentToken: string;
}

export type ChargeFailure =
  | 'DECLINED'
  | 'INVALID_TOKEN'
  | 'INVALID_AMOUNT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNAVAILABLE';

export type ChargeResult =
  | { ok: true; paymentReference: string }
  | { ok: false; reason: ChargeFailure; message: string };

export interface RefundRequest {
  paymentReference: string;
  // Whole pence.
  amountInPence: number;
  // Needed for part refunds: two of the same size must not be treated as one.
  idempotencyKey?: string;
}

export type RefundFailure =
  'NOT_FOUND' | 'AMOUNT_MISMATCH' | 'INVALID_AMOUNT' | 'UNAVAILABLE';

export type RefundResult =
  | { ok: true; refundReference: string }
  | { ok: false; reason: RefundFailure; message: string };

// A hosted checkout page. The customer pays on the provider's own page, and the provider tells us
// the result by a signed webhook. Nothing the browser says can mark an order as paid.
export interface CheckoutRequest {
  orderId: string;
  orderReference: string;
  // True when orderId is a chef booking, so the webhook does not treat it as a restaurant order.
  booking?: boolean;
  // Whole pence. The customer is charged on SALEKFEG's own account for exactly this amount.
  amountInPence: number;
  currency: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
  // The same key always gives the same checkout, so a repeated request never makes a second one.
  idempotencyKey: string;
}

export type CheckoutResult =
  | { ok: true; sessionId: string; url: string }
  | { ok: false; reason: 'UNAVAILABLE'; message: string };

// What became of a checkout that was made earlier.
export type CheckoutLookup =
  | { state: 'open'; url: string }
  | {
      state: 'paid';
      payment?: { intentId: string; amountInPence: number; currency: string };
    }
  | { state: 'expired' }
  | { state: 'unavailable'; message: string };

// What Stripe itself says about a payment.
export interface PaymentInspection {
  orderId: string | null;
  disputed: boolean; // stays true after the dispute is decided
}

export interface PaymentProvider {
  // null means it could not be checked.
  inspectPayment?(paymentIntentId: string): Promise<PaymentInspection | null>;
  readonly name: string;
  // 'token': the browser sends a one-time token and we charge at once (the simulator).
  // 'redirect': the customer is sent to a hosted page and a webhook confirms the payment.
  readonly mode: 'token' | 'redirect';
  // Real providers pay restaurants out later, so the restaurant must be ready to be paid.
  readonly requiresPayoutReadyRestaurant: boolean;
  charge(request: ChargeRequest): Promise<ChargeResult>;
  refund(request: RefundRequest): Promise<RefundResult>;
  createCheckout?(request: CheckoutRequest): Promise<CheckoutResult>;
  findCheckout?(sessionId: string): Promise<CheckoutLookup>;
}

export type ProviderChoice =
  | { ok: true; name: 'simulated' | 'stripe' }
  | {
      ok: false;
      reason: 'NOT_CONFIGURED' | 'SIMULATOR_IN_PRODUCTION' | 'UNKNOWN_PROVIDER';
    };

// Decides which payment provider the API may use. The simulator always succeeds with a test word,
// so it must NEVER run in production: it would hand out free food. In production a real provider
// must be named: 'stripe' needs STRIPE_SECRET_KEY. Anything else is refused.
export function chooseProvider(env: {
  NODE_ENV?: string;
  PAYMENT_PROVIDER?: string;
  STRIPE_SECRET_KEY?: string;
}): ProviderChoice {
  const production = env.NODE_ENV === 'production';
  const wanted = env.PAYMENT_PROVIDER?.trim().toLowerCase() ?? '';
  const name = wanted === '' ? (production ? '' : 'simulated') : wanted;

  if (name === '') return { ok: false, reason: 'NOT_CONFIGURED' };
  if (name === 'simulated') {
    return production
      ? { ok: false, reason: 'SIMULATOR_IN_PRODUCTION' }
      : { ok: true, name: 'simulated' };
  }
  if (name === 'stripe') {
    return env.STRIPE_SECRET_KEY?.trim()
      ? { ok: true, name: 'stripe' }
      : { ok: false, reason: 'NOT_CONFIGURED' };
  }
  return { ok: false, reason: 'UNKNOWN_PROVIDER' };
}
