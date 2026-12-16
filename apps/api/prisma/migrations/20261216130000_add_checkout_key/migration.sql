-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "checkoutKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "orders_customerId_checkoutKey_key" ON "orders"("customerId", "checkoutKey");
