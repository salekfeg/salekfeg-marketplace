import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PayoutReconciliationService } from './payout-reconciliation.service.js';
import { PayoutsController } from './payouts.controller.js';
import { PayoutsService } from './payouts.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule, PaymentsModule],
  controllers: [PayoutsController],
  providers: [PayoutsService, PayoutReconciliationService],
  exports: [PayoutReconciliationService],
})
export class PayoutsModule {}
