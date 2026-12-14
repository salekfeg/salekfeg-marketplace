import { Logger, Module } from '@nestjs/common';
import { createPaymentProvider } from './create-payment-provider.js';
import { PAYMENT_PROVIDER } from './payment-provider.js';

// Provides the one payment provider the whole API shares, so the simulator's memory of payments lasts
// as long as the API runs. The value is null when no provider may be used. Nothing imports this module
// yet: the order service in the next task does.
@Module({
  providers: [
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
  ],
  exports: [PAYMENT_PROVIDER],
})
export class PaymentsModule {}