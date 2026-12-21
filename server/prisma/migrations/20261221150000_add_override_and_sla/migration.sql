-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN "budgetOverride" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "overrideReason" TEXT;

-- AlterTable
ALTER TABLE "ApprovalStep" ADD COLUMN "dueAt" TIMESTAMP(3);
