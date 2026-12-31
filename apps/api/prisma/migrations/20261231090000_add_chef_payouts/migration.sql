ALTER TABLE "chef_profiles" ADD COLUMN "stripeConnectedAccountId" TEXT,
  ADD COLUMN "stripeAccountStatus" "StripeAccountStatus" NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN "stripeOnboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "commissionAcceptedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "chef_profiles_stripeConnectedAccountId_key" ON "chef_profiles"("stripeConnectedAccountId");
