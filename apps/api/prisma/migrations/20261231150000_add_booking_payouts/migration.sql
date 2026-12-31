ALTER TYPE "BookingStatus" ADD VALUE 'COMPLETED';
ALTER TABLE "chef_bookings" ADD COLUMN "completedAt" TIMESTAMP(3), ADD COLUMN "customerConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "problemReportedAt" TIMESTAMP(3), ADD COLUMN "problemNote" TEXT,
  ADD COLUMN "payoutStatus" "PayoutStatus" NOT NULL DEFAULT 'NOT_ELIGIBLE', ADD COLUMN "payoutAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "chefEarningsInPence" INTEGER, ADD COLUMN "stripeTransferId" TEXT;
CREATE UNIQUE INDEX "chef_bookings_stripeTransferId_key" ON "chef_bookings"("stripeTransferId");
