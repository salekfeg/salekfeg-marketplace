CREATE TYPE "OrderRefundStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

CREATE TABLE "order_refunds" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amountInPence" INTEGER NOT NULL CHECK ("amountInPence" > 0),
  "refundedBeforeInPence" INTEGER NOT NULL CHECK ("refundedBeforeInPence" >= 0),
  "restaurantShareInPence" INTEGER NOT NULL CHECK ("restaurantShareInPence" >= 0),
  "paidBy" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "status" "OrderRefundStatus" NOT NULL DEFAULT 'PENDING',
  "reversalId" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_refunds_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "order_refunds_orderId_idx" ON "order_refunds"("orderId");

-- Only one unfinished refund per order (Prisma cannot describe this).
CREATE UNIQUE INDEX "order_refunds_one_pending" ON "order_refunds"("orderId") WHERE "status" = 'PENDING';

ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
