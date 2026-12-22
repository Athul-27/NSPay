-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "ocrData" JSONB,
ADD COLUMN     "ocrStatus" TEXT;

-- AlterTable
ALTER TABLE "ApprovalTemplate" ADD COLUMN     "formFields" JSONB;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "formResponses" JSONB;