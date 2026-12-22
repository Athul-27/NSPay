-- AlterTable
ALTER TABLE "Rate" ADD COLUMN "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN "source" TEXT;
