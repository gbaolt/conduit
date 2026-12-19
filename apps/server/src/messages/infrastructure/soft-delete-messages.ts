import { Prisma } from '@generated/prisma/client';

// A deleted ordinary root keeps its discussion. Only an issue deletion removes the thread.
export async function softDeleteMessages(
  tx: Prisma.TransactionClient,
  roomId: string,
  id: string,
  mode: 'single' | 'thread'
) {
  const wholeThread = mode === 'thread';
  const now = new Date();
  const messages = wholeThread
    ? { roomId, OR: [{ id }, { parentId: id }] }
    : { roomId, id };
  const { count } = await tx.message.updateMany({
    where: { ...messages, deletedAt: null },
    data: {
      deletedAt: now,
      body: '',
      files: [],
      reactions: {},
      mentionedUserIds: [],
      mentionsChannel: false,
      mentionsHere: false,
      linkPreview: Prisma.DbNull,
      pinnedAt: null,
      pinnedById: null,
      ...(wholeThread && { replyCount: 0, lastReplyAt: null }),
    },
  });
  if (!count) return false;
  await tx.issue.updateMany({
    where: { sourceMessage: messages },
    data: { sourceMessageId: null },
  });
  const where = { message: messages };
  await tx.activityItem.deleteMany({ where });
  await tx.savedMessage.deleteMany({ where });
  await tx.messageLink.deleteMany({ where });
  await tx.file.updateMany({
    where: { ...where, deletedAt: null },
    data: { deletedAt: now },
  });
  // Keep the entire thread in Postgres, even when it exceeds a query's parameter limit.
  await tx.$executeRaw`
      WITH thread AS (
        SELECT id FROM "Message"
        WHERE "channelId" = ${roomId}
          AND (id = ${id} OR (${wholeThread} AND "parentId" = ${id}))
      )
      INSERT INTO "SearchSync" ("kind", "targetId", "organizationId", "dueAt", "attempts")
      SELECT target.kind::"SearchSyncKind", target.id, c."organizationId", now(), 0
      FROM (
        SELECT 'MESSAGE' AS kind, id FROM thread
        UNION ALL
        SELECT 'FILE', f.id FROM "File" f JOIN thread t ON t.id = f."messageId"
      ) target CROSS JOIN "Channel" c
      WHERE c.id = ${roomId}
      ON CONFLICT ("kind", "targetId")
      DO UPDATE SET "dueAt" = now(), "attempts" = 0, "lastError" = NULL
    `;
  return true;
}
