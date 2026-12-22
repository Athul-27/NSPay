-- AlterTable
ALTER TABLE "ApprovalTemplate" ADD COLUMN "quorum" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "StepDecision" (
    "id" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StepDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StepDecision_stepId_approverId_key" ON "StepDecision"("stepId", "approverId");

-- CreateIndex
CREATE INDEX "StepDecision_stepId_idx" ON "StepDecision"("stepId");

-- AddForeignKey
ALTER TABLE "StepDecision" ADD CONSTRAINT "StepDecision_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "ApprovalStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepDecision" ADD CONSTRAINT "StepDecision_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
