import type { LiveStream } from '@conduit/contract';

import type { LiveQuery } from '@/realtime/domain/live-queries.port';

/** The columns of `Message` that `MessageSchema` reads. */
const MESSAGE_COLUMNS = [
  'id',
  'channelId',
  'authorId',
  'clientId',
  'parentId',
  'issueId',
  'alsoSentToChannel',
  'body',
  'mentionedUserIds',
  'mentionsChannel',
  'mentionsHere',
  'reactions',
  'replyCount',
  'lastReplyAt',
  'linkPreview',
  'files',
  'pinnedAt',
  'pinnedById',
  'editedAt',
  'deletedAt',
  'createdAt',
  'updatedAt',
]
  // Raw rows carry database column names; the client parses them with `MessageSchema`.
  .map((column) =>
    column === 'channelId' ? 'm."channelId" AS "roomId"' : `m."${column}"`
  )
  .join(', ');

/** Who is asking. The server fills the viewer's ids into a query, so a client can only ask for its own rows. */
export type StreamViewer = { userId: string; organizationId: string };

/**
 * The SQL each stream may run. The client never sends SQL, only a stream.
 * New messages, edits, deletes, reactions, reply counts, pins, and previews all bump `updatedAt`,
 * so one query carries every change to a conversation.
 */
export function queryFor(stream: LiveStream, viewer: StreamViewer): LiveQuery {
  switch (stream.kind) {
    case 'canvasYjs':
      return {
        sql: 'SELECT id::text AS id, "clientId"::text AS "clientId", update FROM "CanvasYjsUpdate" WHERE "canvasId" = $1 AND id > $2::bigint',
        parameters: [stream.canvasId, stream.after],
      };
    case 'canvasAwareness':
      return {
        sql: 'SELECT "canvasId", "clientId"::text AS "clientId", "userId", "canWrite", update, "seenAt" FROM "CanvasAwareness" WHERE "canvasId" = $1 AND "seenAt" >= $2 AND "userId" <> $3',
        parameters: [stream.canvasId, stream.since, viewer.userId],
      };
    case 'canvasActivity':
      return {
        sql: 'SELECT "commentsRevision", "versionsRevision" FROM "Canvas" WHERE "id" = $1',
        parameters: [stream.canvasId],
      };
    case 'conversation':
      return {
        sql: `SELECT ${MESSAGE_COLUMNS}, i."assigneeId" AS "issueAssigneeId" FROM "Message" m LEFT JOIN "Issue" i ON i."id" = m."issueId" WHERE m."channelId" = $1 AND (m."parentId" IS NULL OR m."alsoSentToChannel") AND m."updatedAt" >= $2`,
        parameters: [stream.roomId, stream.since],
      };
    case 'thread':
      // The root rides along so its edits and reactions reach the open panel. `roomId` stays in the
      // predicate, so a `parentId` from another channel matches nothing.
      return {
        sql: `SELECT ${MESSAGE_COLUMNS}, i."assigneeId" AS "issueAssigneeId" FROM "Message" m LEFT JOIN "Issue" i ON i."id" = m."issueId" WHERE m."channelId" = $1 AND (m."parentId" = $2 OR m."id" = $2) AND m."updatedAt" >= $3`,
        parameters: [stream.roomId, stream.parentId, stream.since],
      };
    case 'typing':
      return {
        sql: 'SELECT "userId", "parentId", "until" FROM "TypingState" WHERE "channelId" = $1 AND "until" >= $2 AND "userId" <> $3',
        parameters: [stream.roomId, stream.since, viewer.userId],
      };
    case 'sidebar':
      // A DM row carries its latest message for the DM list's preview. `lastMessageAt` is that message's
      // `createdAt`, so the join finds it without a subquery.
      return {
        sql: `SELECT cm."channelId" AS "roomId", c."lastMessageAt", cm."joinedAt", rs."lastReadAt", (d."channelId" IS NOT NULL) AS "hasDraft", cm."mutedAt", m."authorId" AS "lastAuthorId", m."body" AS "lastBody"
FROM "ChannelMember" cm
JOIN "Channel" c ON c."id" = cm."channelId"
LEFT JOIN "ReadState" rs ON rs."channelId" = cm."channelId" AND rs."userId" = cm."userId"
LEFT JOIN "Draft" d ON d."channelId" = cm."channelId" AND d."userId" = cm."userId" AND d."parentId" = '' AND d."body" <> ''
LEFT JOIN "Message" m ON c."kind" = 'DM' AND m."channelId" = c."id" AND m."createdAt" = c."lastMessageAt" AND m."deletedAt" IS NULL AND (m."parentId" IS NULL OR m."alsoSentToChannel")
WHERE cm."userId" = $1 AND c."organizationId" = $2`,
        parameters: [viewer.userId, viewer.organizationId],
      };
    case 'feed':
      // Leaves out items in rooms the viewer left, except assignments in public channels, as the feed list
      // does. The unread rows are the rail's badge. Assignments stay after they are read, with only the issue's
      // revision, so an open Activity refetches when one is edited, deleted or no longer visible.
      return {
        sql: `SELECT a."id", a."kind", a."channelId" AS "roomId", a."readAt", a."createdAt", a."updatedAt", i."revision" AS "issueRevision"
FROM "ActivityItem" a
JOIN "Channel" c ON c."id" = a."channelId"
LEFT JOIN "ChannelMember" cm ON cm."channelId" = a."channelId" AND cm."userId" = a."userId"
LEFT JOIN "Message" m ON a."kind" = 'ISSUE_ASSIGNED' AND m."id" = a."messageId"
LEFT JOIN "Issue" i ON i."id" = m."issueId"
WHERE a."userId" = $1 AND a."organizationId" = $2
  AND (a."readAt" IS NULL OR a."kind" = 'ISSUE_ASSIGNED')
  AND (cm."userId" IS NOT NULL OR (a."kind" = 'ISSUE_ASSIGNED' AND c."kind" = 'CHANNEL' AND c."visibility" = 'PUBLIC'))`,
        parameters: [viewer.userId, viewer.organizationId],
      };
    case 'issueHits':
      // The same rule as `accessibleRoomWhere`, checked as each change arrives. Only ids and times leave.
      return {
        sql: `SELECT i."id", i."updatedAt"::text AS "updatedAt"
FROM "Issue" i
JOIN "Channel" c ON c."id" = i."channelId"
JOIN "Member" wm ON wm."organizationId" = $2 AND wm."userId" = $1
LEFT JOIN "MemberDeactivation" md ON md."memberId" = wm."id"
LEFT JOIN "ChannelMember" cm ON cm."channelId" = c."id" AND cm."userId" = $1
WHERE i."id" = ANY($3) AND i."organizationId" = $2 AND c."organizationId" = $2 AND i."deletedAt" IS NULL AND c."issuePrefix" IS NOT NULL
  AND md."memberId" IS NULL
  AND ((c."kind" = 'CHANNEL' AND c."visibility" = 'PUBLIC') OR cm."userId" IS NOT NULL)`,
        parameters: [viewer.userId, viewer.organizationId, stream.issueIds],
      };
    case 'presence':
      return {
        sql: 'SELECT "userId", "lastActiveAt", "away" FROM "Presence" WHERE "organizationId" = $1',
        parameters: [viewer.organizationId],
      };
  }
}
