-- CreateEnum
CREATE TYPE "StripeAccountStatus" AS ENUM ('NOT_STARTED', 'PENDING', 'RESTRICTED', 'ACTIVE', 'REJECTED');
CREATE TYPE "PayoutStatus" AS ENUM ('NOT_ELIGIBLE', 'ELIGIBLE', 'APPROVED', 'TRANSFERRED', 'FAILED', 'CANCELLED');
CREATE TYPE "PaymentRecordStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED');
CREATE TYPE "TransferStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REVERSED');
CREATE TYPE "PayoutApprovalStatus" AS ENUM ('APPROVED', 'REJECTED');
CREATE TYPE "WebhookProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED');

-- AlterTable
ALTER TABLE "restaurants"
  ADD COLUMN "country" TEXT NOT NULL DEFAULT 'GB',
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'GBP',
  ADD COLUMN "stripeConnectedAccountId" TEXT,
  ADD COLUMN "stripeAccountStatus" "StripeAccountStatus" NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN "stripeOnboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "commissionBasisPoints" INTEGER,
  ADD COLUMN "commissionPolicyAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "commissionPolicyVersion" TEXT,
  ADD COLUMN "commissionAcceptedBasisPoints" INTEGER;

ALTER TABLE "orders"
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'GBP',
  ADD COLUMN "restaurantEarningsInPence" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "payoutStatus" "PayoutStatus" NOT NULL DEFAULT 'NOT_ELIGIBLE',
  ADD COLUMN "customerConfirmedAt" TIMESTAMP(3);

-- Existing orders: what would be transferred is food minus commission, plus the delivery fee.
UPDATE "orders"
SET "restaurantEarningsInPence" = "subtotalInPence" - "commissionInPence" + "deliveryFeeInPence";

-- The platform commission starts at 10%.
ALTER TABLE "platform_settings" ALTER COLUMN "commissionBasisPoints" SET DEFAULT 1000;
INSERT INTO "platform_settings" ("id", "commissionBasisPoints", "serviceFeeInPence", "updatedAt")
VALUES ('default', 1000, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO UPDATE SET "commissionBasisPoints" = 1000 WHERE "platform_settings"."commissionBasisPoints" = 0;

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "stripePaymentIntentId" TEXT,
    "stripeCheckoutSessionId" TEXT,
    "amountInPence" INTEGER NOT NULL,
    "refundedInPence" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "status" "PaymentRecordStatus" NOT NULL DEFAULT 'PENDING',
    "paymentMethod" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transfers" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "stripeTransferId" TEXT,
    "amountInPence" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GBP',
    "status" "TransferStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "transfers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payout_approvals" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "status" "PayoutApprovalStatus" NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payout_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_webhooks" (
    "id" TEXT NOT NULL,
    "stripeEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'platform',
    "processingStatus" "WebhookProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_webhooks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "restaurants_stripeConnectedAccountId_key" ON "restaurants"("stripeConnectedAccountId");
CREATE UNIQUE INDEX "payments_stripePaymentIntentId_key" ON "payments"("stripePaymentIntentId");
CREATE UNIQUE INDEX "payments_stripeCheckoutSessionId_key" ON "payments"("stripeCheckoutSessionId");
CREATE INDEX "payments_orderId_idx" ON "payments"("orderId");
CREATE UNIQUE INDEX "transfers_stripeTransferId_key" ON "transfers"("stripeTransferId");
CREATE UNIQUE INDEX "transfers_idempotencyKey_key" ON "transfers"("idempotencyKey");
CREATE INDEX "transfers_orderId_idx" ON "transfers"("orderId");
CREATE INDEX "transfers_restaurantId_status_idx" ON "transfers"("restaurantId", "status");
CREATE INDEX "payout_approvals_orderId_idx" ON "payout_approvals"("orderId");
CREATE UNIQUE INDEX "payment_webhooks_stripeEventId_key" ON "payment_webhooks"("stripeEventId");
CREATE INDEX "payment_webhooks_processingStatus_createdAt_idx" ON "payment_webhooks"("processingStatus", "createdAt");

-- Database safeguards that Prisma cannot describe in the schema:
-- an order can have only one successful payment, and only one pending or successful transfer.
CREATE UNIQUE INDEX "payments_one_success_per_order" ON "payments"("orderId")
  WHERE "status" IN ('SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED');
CREATE UNIQUE INDEX "transfers_one_live_per_order" ON "transfers"("orderId")
  WHERE "status" IN ('PENDING', 'SUCCEEDED');

-- Money can never be negative, and a rate is between 0 and 100%.
ALTER TABLE "payments" ADD CONSTRAINT "payments_amounts_check"
  CHECK ("amountInPence" > 0 AND "refundedInPence" >= 0 AND "refundedInPence" <= "amountInPence");
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_amount_check" CHECK ("amountInPence" > 0);
ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_commission_check"
  CHECK ("commissionBasisPoints" IS NULL OR ("commissionBasisPoints" >= 0 AND "commissionBasisPoints" <= 10000));
ALTER TABLE "orders" ADD CONSTRAINT "orders_earnings_check" CHECK ("restaurantEarningsInPence" >= 0);

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payout_approvals" ADD CONSTRAINT "payout_approvals_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payout_approvals" ADD CONSTRAINT "payout_approvals_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
