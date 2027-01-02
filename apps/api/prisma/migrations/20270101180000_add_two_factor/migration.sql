ALTER TABLE "users" ADD COLUMN "totpSecret" TEXT, ADD COLUMN "totpEnabledAt" TIMESTAMP(3),
  ADD COLUMN "totpLastStep" INTEGER, ADD COLUMN "backupCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "sessions" ADD COLUMN "twoFactorAt" TIMESTAMP(3);
