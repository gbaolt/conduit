-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('BACKLOG', 'TODO', 'IN_PROGRESS', 'DONE', 'CANCELED');

-- CreateEnum
CREATE TYPE "IssuePriority" AS ENUM ('NONE', 'URGENT', 'HIGH', 'MEDIUM', 'LOW');

-- AlterTable
ALTER TABLE "Channel" ADD COLUMN     "issueCounter" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "issuePrefix" TEXT;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "issueId" TEXT;

-- CreateTable
CREATE TABLE "Issue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "creatorId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "IssueStatus" NOT NULL DEFAULT 'BACKLOG',
    "priority" "IssuePriority" NOT NULL DEFAULT 'NONE',
    "assigneeId" TEXT,
    "dueDate" DATE,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "sourceMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueLabel" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "color" TEXT NOT NULL,

    CONSTRAINT "IssueLabel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueLabelLink" (
    "channelId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "labelId" TEXT NOT NULL,

    CONSTRAINT "IssueLabelLink_pkey" PRIMARY KEY ("issueId","labelId")
);

-- CreateTable
CREATE TABLE "IssueEvent" (
    "issueId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueEvent_pkey" PRIMARY KEY ("issueId","revision")
);

-- CreateIndex
CREATE INDEX "Issue_channelId_status_createdAt_id_idx" ON "Issue"("channelId", "status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Issue_organizationId_assigneeId_createdAt_id_idx" ON "Issue"("organizationId", "assigneeId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Issue_organizationId_creatorId_createdAt_id_idx" ON "Issue"("organizationId", "creatorId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Issue_sourceMessageId_idx" ON "Issue"("sourceMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_channelId_number_key" ON "Issue"("channelId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_id_channelId_key" ON "Issue"("id", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_organizationId_creatorId_requestKey_key" ON "Issue"("organizationId", "creatorId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "IssueLabel_id_channelId_key" ON "IssueLabel"("id", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "IssueLabel_channelId_normalizedName_key" ON "IssueLabel"("channelId", "normalizedName");

-- CreateIndex
CREATE INDEX "IssueLabelLink_labelId_idx" ON "IssueLabelLink"("labelId");

-- CreateIndex
CREATE UNIQUE INDEX "Channel_organizationId_issuePrefix_key" ON "Channel"("organizationId", "issuePrefix");

-- CreateIndex
CREATE UNIQUE INDEX "Channel_id_organizationId_key" ON "Channel"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Message_issueId_key" ON "Message"("issueId");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_channelId_organizationId_fkey" FOREIGN KEY ("channelId", "organizationId") REFERENCES "Channel"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueLabel" ADD CONSTRAINT "IssueLabel_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueLabelLink" ADD CONSTRAINT "IssueLabelLink_issueId_channelId_fkey" FOREIGN KEY ("issueId", "channelId") REFERENCES "Issue"("id", "channelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueLabelLink" ADD CONSTRAINT "IssueLabelLink_labelId_channelId_fkey" FOREIGN KEY ("labelId", "channelId") REFERENCES "IssueLabel"("id", "channelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueEvent" ADD CONSTRAINT "IssueEvent_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The display key is permanent, including while the Issues tab is hidden.
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_issue_prefix_check" CHECK (
    "issuePrefix" IS NULL OR ("kind" = 'CHANNEL' AND "issuePrefix" ~ '^[A-Z][A-Z0-9]{0,15}$')
);
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_issue_counter_check" CHECK ("issueCounter" >= 0);
ALTER TABLE "Message" ADD CONSTRAINT "Message_issue_root_check" CHECK ("issueId" IS NULL OR "parentId" IS NULL);

CREATE FUNCTION guard_issue_numbering() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (OLD."issuePrefix" IS NOT NULL AND NEW."issuePrefix" IS DISTINCT FROM OLD."issuePrefix")
        OR NEW."issueCounter" < OLD."issueCounter" THEN
        RAISE EXCEPTION 'Issue prefixes are permanent and counters cannot decrease';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "Channel_guard_issue_numbering"
BEFORE UPDATE OF "issuePrefix", "issueCounter" ON "Channel"
FOR EACH ROW EXECUTE FUNCTION guard_issue_numbering();
