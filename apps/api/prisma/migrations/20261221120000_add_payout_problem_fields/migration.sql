-- AlterTable
ALTER TABLE "orders"
  ADD COLUMN "problemReportedAt" TIMESTAMP(3),
  ADD COLUMN "problemNote" TEXT;

-- CreateIndex
CREATE INDEX "orders_payoutStatus_status_idx" ON "orders"("payoutStatus", "status");
