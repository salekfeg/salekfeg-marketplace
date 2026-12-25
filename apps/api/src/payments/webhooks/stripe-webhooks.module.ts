import { Module } from '@nestjs/common';
import { OrdersModule } from '../../orders/orders.module.js';
import { PayoutsModule } from '../../payouts/payouts.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { PaymentsModule } from '../payments.module.js';
import { StripeWebhookController } from './stripe-webhook.controller.js';
import { StripeWebhookService } from './stripe-webhook.service.js';

@Module({
  imports: [PrismaModule, OrdersModule, PaymentsModule, PayoutsModule],
  controllers: [StripeWebhookController],
  providers: [StripeWebhookService],
})
export class StripeWebhooksModule {}
