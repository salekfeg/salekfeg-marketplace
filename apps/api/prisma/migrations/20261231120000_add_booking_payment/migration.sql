ALTER TYPE "BookingStatus" ADD VALUE 'CONFIRMED';
ALTER TABLE "chef_bookings" ADD COLUMN "stripeCheckoutSessionId" TEXT, ADD COLUMN "stripePaymentIntentId" TEXT, ADD COLUMN "paidAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "chef_bookings_stripeCheckoutSessionId_key" ON "chef_bookings"("stripeCheckoutSessionId");
CREATE UNIQUE INDEX "chef_bookings_stripePaymentIntentId_key" ON "chef_bookings"("stripePaymentIntentId");
