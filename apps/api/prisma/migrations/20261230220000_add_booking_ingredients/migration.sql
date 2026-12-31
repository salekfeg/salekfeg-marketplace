ALTER TABLE "chef_bookings" ADD COLUMN "hasIngredients" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "ingredientsInPence" INTEGER NOT NULL DEFAULT 0;
