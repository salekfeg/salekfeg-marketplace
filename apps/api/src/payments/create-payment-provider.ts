import { chooseProvider, type PaymentProvider } from './payment-provider.js';
import { SimulatedPaymentProvider } from './simulated-payment.provider.js';
import { StripePaymentProvider } from './stripe/stripe-payment.provider.js';

export type ProviderSetup =
  | { provider: PaymentProvider; warning?: string }
  | { provider: null; problem: string };

// Builds the payment provider the API will use. When none may be used, the answer says why, and the
// order API then refuses to take orders instead of guessing.
export function createPaymentProvider(env: {
  NODE_ENV?: string;
  PAYMENT_PROVIDER?: string;
  STRIPE_SECRET_KEY?: string;
}): ProviderSetup {
  const choice = chooseProvider(env);

  if (choice.ok && choice.name === 'stripe') {
    return {
      provider: new StripePaymentProvider(env.STRIPE_SECRET_KEY!.trim()),
    };
  }
  if (choice.ok) {
    return {
      provider: new SimulatedPaymentProvider(),
      warning:
        'The payment SIMULATOR is active. No real money is taken. Never use it in production.',
    };
  }

  const problems = {
    NOT_CONFIGURED:
      'No payment provider is configured, so orders cannot be taken.',
    SIMULATOR_IN_PRODUCTION:
      'The payment simulator was asked for in production. It is refused, so orders cannot be taken.',
    UNKNOWN_PROVIDER:
      'The configured payment provider is not supported, so orders cannot be taken.',
  } as const;

  return { provider: null, problem: problems[choice.reason] };
}
