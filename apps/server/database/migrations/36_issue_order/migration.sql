-- DropIndex
DROP INDEX "Issue_channelId_status_createdAt_id_idx";

-- DropIndex
DROP INDEX "Issue_organizationId_assigneeId_createdAt_id_idx";

-- DropIndex
DROP INDEX "Issue_organizationId_creatorId_createdAt_id_idx";

-- AlterTable
ALTER TABLE "Issue" ADD COLUMN "rank" DOUBLE PRECISION;

-- The former createdAt DESC order becomes ascending rank, retaining the id tie-breaker.
UPDATE "Issue" SET "rank" = -EXTRACT(EPOCH FROM "createdAt") * 1000;

ALTER TABLE "Issue" ALTER COLUMN "rank" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Issue_channelId_status_rank_createdAt_id_idx" ON "Issue"("channelId", "status", "rank", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Issue_organizationId_assigneeId_rank_createdAt_id_idx" ON "Issue"("organizationId", "assigneeId", "rank", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Issue_organizationId_creatorId_rank_createdAt_id_idx" ON "Issue"("organizationId", "creatorId", "rank", "createdAt" DESC, "id" DESC);
