import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { OrderPaymentsService } from './order-payments.service.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { RestaurantOrdersController } from './restaurant-orders.controller.js';
import { RestaurantOrdersService } from './restaurant-orders.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule, PaymentsModule],
  controllers: [
    OrdersController,
    RestaurantOrdersController,
    AdminOrdersController,
  ],
  providers: [
    OrdersService,
    OrderLifecycleService,
    RestaurantOrdersService,
    AdminOrdersService,
    OrderPaymentsService,
  ],
  exports: [OrderPaymentsService],
})
export class OrdersModule {}
