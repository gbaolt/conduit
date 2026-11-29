-- AlterTable
ALTER TABLE "Canvas" ADD COLUMN     "yjsCompactions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "yjsPruneAfter" TIMESTAMP(3),
ADD COLUMN     "yjsPruneThrough" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "yjsState" BYTEA,
ADD COLUMN     "yjsUnfoldedBytes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "yjsWatermark" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CanvasYjsUpdate" (
    "id" BIGSERIAL NOT NULL,
    "canvasId" TEXT NOT NULL,
    "clientId" BIGINT NOT NULL,
    "batchId" TEXT NOT NULL,
    "update" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CanvasYjsUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CanvasAwareness" (
    "canvasId" TEXT NOT NULL,
    "clientId" BIGINT NOT NULL,
    "userId" TEXT NOT NULL,
    "canWrite" BOOLEAN NOT NULL,
    "update" BYTEA NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CanvasAwareness_pkey" PRIMARY KEY ("canvasId","clientId")
);

-- CreateIndex
CREATE INDEX "CanvasYjsUpdate_canvasId_id_idx" ON "CanvasYjsUpdate"("canvasId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CanvasYjsUpdate_canvasId_batchId_key" ON "CanvasYjsUpdate"("canvasId", "batchId");

-- CreateIndex
CREATE INDEX "CanvasAwareness_userId_idx" ON "CanvasAwareness"("userId");

-- CreateIndex
CREATE INDEX "Canvas_yjsPruneAfter_idx" ON "Canvas"("yjsPruneAfter");

-- AddForeignKey
ALTER TABLE "CanvasYjsUpdate" ADD CONSTRAINT "CanvasYjsUpdate_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CanvasAwareness" ADD CONSTRAINT "CanvasAwareness_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CanvasAwareness" ADD CONSTRAINT "CanvasAwareness_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
