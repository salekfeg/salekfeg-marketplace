ALTER TABLE "orders" ADD COLUMN "emailedStatus" "OrderStatus";
-- Existing orders count as already told, so nobody gets a flood of old news.
UPDATE "orders" SET "emailedStatus" = "status";
