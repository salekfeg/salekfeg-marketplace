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
  // Whole pence. Only full refunds are supported for now.
  amountInPence: number;
}

export type RefundFailure = 'NOT_FOUND' | 'AMOUNT_MISMATCH' | 'INVALID_AMOUNT' | 'UNAVAILABLE';

export type RefundResult =
  | { ok: true; refundReference: string }
  | { ok: false; reason: RefundFailure; message: string };

export interface PaymentProvider {
  readonly name: string;
  charge(request: ChargeRequest): Promise<ChargeResult>;
  refund(request: RefundRequest): Promise<RefundResult>;
}

export type ProviderChoice =
  | { ok: true; name: 'simulated' }
  | { ok: false; reason: 'NOT_CONFIGURED' | 'SIMULATOR_IN_PRODUCTION' | 'UNKNOWN_PROVIDER' };

// Decides which payment provider the API may use. The simulator always succeeds with a test word,
// so it must NEVER run in production: it would hand out free food. In production a real provider
// must be named. Only the simulator exists today, so anything else is refused.
export function chooseProvider(env: {
  NODE_ENV?: string;
  PAYMENT_PROVIDER?: string;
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
  return { ok: false, reason: 'UNKNOWN_PROVIDER' };
}