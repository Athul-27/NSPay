-- CreateEnum
CREATE TYPE "ReceiptCategory" AS ENUM ('FLIGHT', 'HOTEL', 'FOOD', 'LOCAL_TRANSPORT', 'OTHER');

-- AlterEnum
ALTER TYPE "RequestStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "ApprovalTemplate" ADD COLUMN     "maxAmountUsd" DECIMAL(14,2),
ADD COLUMN     "minAmountUsd" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "category" "ReceiptCategory" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "requestId" TEXT,
ALTER COLUMN "reimbursementId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "TravelRequest" ADD COLUMN     "passportNumber" TEXT,
ADD COLUMN     "visaRequired" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ProjectBudget" (
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthlyLimitUsd" DECIMAL(14,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ProjectBudget_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "Rate" (
    "currency" TEXT NOT NULL,
    "rateToUsd" DECIMAL(18,8) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rate_pkey" PRIMARY KEY ("currency")
);

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PurchaseRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
