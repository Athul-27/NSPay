-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "amountUsd" DECIMAL(14,2),
ADD COLUMN     "fxRateToUsd" DECIMAL(18,8);

-- AlterTable
ALTER TABLE "Reimbursement" ADD COLUMN     "amountUsd" DECIMAL(14,2),
ADD COLUMN     "fxRateToUsd" DECIMAL(18,8);

-- AlterTable
ALTER TABLE "TravelRequest" ADD COLUMN     "estimatedCostUsd" DECIMAL(14,2),
ADD COLUMN     "fxRateToUsd" DECIMAL(18,8);
