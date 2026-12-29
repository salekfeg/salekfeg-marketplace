import { Logger, Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MyRestaurantModule } from '../my-restaurant/my-restaurant.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CONNECT_GATEWAY } from './connect-gateway.js';
import { createPaymentProvider } from './create-payment-provider.js';
import { PAYMENT_PROVIDER } from './payment-provider.js';
import { RestaurantPaymentsController } from './restaurant-payments.controller.js';
import { RestaurantPaymentsService } from './restaurant-payments.service.js';
import { PAYOUT_GATEWAY } from '../payouts/payout-gateway.js';
import { StripeConnectGateway } from './stripe/stripe-connect.gateway.js';
import { StripePayoutGateway } from './stripe/stripe-payout.gateway.js';

// Provides the one payment provider the whole API shares, so the simulator's memory of payments lasts
// as long as the API runs. The value is null when no provider may be used. The order service uses it.
// Also provides the connected-accounts gateway (Stripe). It is null until a Stripe key is set.
@Module({
  imports: [PrismaModule, AuthModule, AuditModule, MyRestaurantModule],
  controllers: [RestaurantPaymentsController],
  providers: [
    RestaurantPaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: () => {
        const logger = new Logger('Payments');
        const setup = createPaymentProvider(process.env);

        if (!setup.provider) {
          logger.error(setup.problem);
          return null;
        }
        if (setup.warning) logger.warn(setup.warning);
        return setup.provider;
      },
    },
    {
      provide: CONNECT_GATEWAY,
      useFactory: () => {
        const key = process.env.STRIPE_SECRET_KEY?.trim();
        if (!key) {
          new Logger('Payments').warn(
            'STRIPE_SECRET_KEY is not set, so restaurant payout setup is off.',
          );
          return null;
        }
        return new StripeConnectGateway(key);
      },
    },
    /*{
      provide: PAYOUT_GATEWAY,
      useFactory: () => {
        const key = process.env.STRIPE_SECRET_KEY?.trim();
        return key ? new StripePayoutGateway(key) : null;
      },
    }*/{
  provide: PAYOUT_GATEWAY,
  useFactory: () => {
    const key = process.env.STRIPE_SECRET_KEY?.trim();

    if (!key) return null;

    const gateway = new StripePayoutGateway(key);

    void gateway.inspectCharge().catch((error) => {
      new Logger('Payments').error(
        'Stripe charge diagnostic failed',
        error instanceof Error ? error.stack : String(error),
      );
    });

    return gateway;
  },
},
  ],
  exports: [
    PAYMENT_PROVIDER,
    CONNECT_GATEWAY,
    PAYOUT_GATEWAY,
    RestaurantPaymentsService,
  ],
})
export class PaymentsModule {}
