ALTER TABLE "chef_bookings" ADD COLUMN "emailedStatus" "BookingStatus";
-- Existing bookings count as already told.
UPDATE "chef_bookings" SET "emailedStatus" = "status";
