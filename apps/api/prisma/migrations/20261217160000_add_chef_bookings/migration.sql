-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('REQUESTED', 'QUOTED', 'AWAITING_PAYMENT', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "chef_bookings" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "chefProfileId" TEXT NOT NULL,
    "packageName" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "time" TEXT NOT NULL,
    "guests" INTEGER NOT NULL,
    "addressLine" TEXT NOT NULL,
    "postcode" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "note" TEXT,
    "priceInPence" INTEGER,
    "status" "BookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "declineReason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chef_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chef_bookings_reference_key" ON "chef_bookings"("reference");

-- CreateIndex
CREATE INDEX "chef_bookings_customerId_createdAt_idx" ON "chef_bookings"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "chef_bookings_chefProfileId_createdAt_idx" ON "chef_bookings"("chefProfileId", "createdAt");

-- AddForeignKey
ALTER TABLE "chef_bookings" ADD CONSTRAINT "chef_bookings_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chef_bookings" ADD CONSTRAINT "chef_bookings_chefProfileId_fkey" FOREIGN KEY ("chefProfileId") REFERENCES "chef_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
