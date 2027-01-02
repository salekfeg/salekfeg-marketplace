import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminChefsModule } from './admin-chefs/admin-chefs.module.js';
import { AdminRestaurantsModule } from './admin-restaurants/admin-restaurants.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { NotificationsModule } from './notifications/order-emails.js';
import { HealthModule } from './health/health.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { ImagesModule } from './images/images.module.js';
import { ListingsModule } from './listings/listings.module.js';
import { MyChefModule } from './my-chef/my-chef.module.js';
import { MyRestaurantModule } from './my-restaurant/my-restaurant.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { StripeWebhooksModule } from './payments/webhooks/stripe-webhooks.module.js';
import { PayoutsModule } from './payouts/payouts.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    // General safety net: 100 requests per minute per IP address.
    // Individual routes can set stricter limits with @Throttle().
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
    PrismaModule,
    HealthModule,
    AuthModule,
    NotificationsModule,
    ListingsModule,
    MyRestaurantModule,
    MyChefModule,
    AdminRestaurantsModule,
    AdminChefsModule,
    ImagesModule,
    OrdersModule,
    BookingsModule,
    StripeWebhooksModule,
    PayoutsModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
