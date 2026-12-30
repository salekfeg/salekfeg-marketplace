CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'WON', 'LOST');
ALTER TABLE "orders" ADD COLUMN "disputeStatus" "DisputeStatus", ADD COLUMN "disputeId" TEXT;

-- Disputes recorded before now exist only in the audit trail. Treat them as open, to be safe.
UPDATE "orders" o SET "disputeStatus" = 'OPEN', "disputeId" = a."metadata"->>'disputeId'
FROM "audit_logs" a
WHERE a."action" = 'payment.dispute_opened' AND a."targetId" = o."id";
