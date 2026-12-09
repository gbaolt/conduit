-- CreateEnum
CREATE TYPE "RoomBookmarkKind" AS ENUM ('LINK', 'CANVAS', 'FILE');

-- AlterTable
ALTER TABLE "Channel" ADD COLUMN     "tabAudience" "ChannelAudience" NOT NULL DEFAULT 'EVERYONE',
ADD COLUMN     "tabLayout" JSONB NOT NULL DEFAULT '{"order":[],"hidden":[]}';

-- CreateTable
CREATE TABLE "RoomFolder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomBookmark" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "folderId" TEXT,
    "kind" "RoomBookmarkKind" NOT NULL,
    "title" TEXT NOT NULL,
    "emoji" TEXT,
    "url" TEXT,
    "canvasId" TEXT,
    "fileId" TEXT,
    "position" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomBookmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageLink" (
    "messageId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLink_pkey" PRIMARY KEY ("messageId","position")
);

-- CreateIndex
CREATE INDEX "RoomFolder_organizationId_idx" ON "RoomFolder"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomFolder_channelId_name_key" ON "RoomFolder"("channelId", "name");

-- CreateIndex
CREATE INDEX "RoomBookmark_channelId_folderId_position_idx" ON "RoomBookmark"("channelId", "folderId", "position");

-- CreateIndex
CREATE INDEX "RoomBookmark_folderId_idx" ON "RoomBookmark"("folderId");

-- CreateIndex
CREATE INDEX "RoomBookmark_organizationId_idx" ON "RoomBookmark"("organizationId");

-- CreateIndex
CREATE INDEX "RoomBookmark_canvasId_idx" ON "RoomBookmark"("canvasId");

-- CreateIndex
CREATE INDEX "RoomBookmark_fileId_idx" ON "RoomBookmark"("fileId");

-- CreateIndex
CREATE INDEX "MessageLink_channelId_createdAt_idx" ON "MessageLink"("channelId", "createdAt");

-- AddForeignKey
ALTER TABLE "RoomFolder" ADD CONSTRAINT "RoomFolder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomFolder" ADD CONSTRAINT "RoomFolder_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomFolder" ADD CONSTRAINT "RoomFolder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "RoomFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomBookmark" ADD CONSTRAINT "RoomBookmark_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
