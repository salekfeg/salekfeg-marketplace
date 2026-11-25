-- AlterTable
ALTER TABLE "chef_profiles" ADD COLUMN     "availableWeekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "foodSafetyDeclaredAt" TIMESTAMP(3),
ADD COLUMN     "minimumNoticeDays" INTEGER NOT NULL DEFAULT 2;

-- CreateTable
CREATE TABLE "chef_blocked_dates" (
    "id" TEXT NOT NULL,
    "chefProfileId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chef_blocked_dates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chef_portfolio_images" (
    "id" TEXT NOT NULL,
    "chefProfileId" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chef_portfolio_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chef_blocked_dates_chefProfileId_idx" ON "chef_blocked_dates"("chefProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "chef_blocked_dates_chefProfileId_date_key" ON "chef_blocked_dates"("chefProfileId", "date");

-- CreateIndex
CREATE INDEX "chef_portfolio_images_chefProfileId_idx" ON "chef_portfolio_images"("chefProfileId");

-- AddForeignKey
ALTER TABLE "chef_blocked_dates" ADD CONSTRAINT "chef_blocked_dates_chefProfileId_fkey" FOREIGN KEY ("chefProfileId") REFERENCES "chef_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chef_portfolio_images" ADD CONSTRAINT "chef_portfolio_images_chefProfileId_fkey" FOREIGN KEY ("chefProfileId") REFERENCES "chef_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
