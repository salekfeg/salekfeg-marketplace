-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "allergensConfirmedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "allergensProvided" BOOLEAN NOT NULL DEFAULT false;
