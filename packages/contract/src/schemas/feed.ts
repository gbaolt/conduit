import { z } from 'zod';

import { IssueStatusSchema } from '@/schemas/issues';
import { RoomKindSchema } from '@/schemas/rooms';

/** The things that put an item in a member's Activity. */
export const ActivityKindSchema = z.enum([
  'mention',
  'thread_reply',
  'reaction',
  'room_add',
  'issue_assigned',
]);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;

/** How urgent an unread mention or reply is for its recipient. The model judges it. */
export const ActivityUrgencySchema = z.enum(['urgent', 'normal', 'low']);
export type ActivityUrgency = z.infer<typeof ActivityUrgencySchema>;

/** One `feed.rank` call judges at most this many unread items. */
export const FEED_RANK_MAX = 20;
export const URGENCY_REASON_MAX = 60;

export const FEED_PAGE_DEFAULT = 30;
export const FEED_PAGE_MAX = 100;
/** A message body in an entry is cut to this many characters. */
export const FEED_EXCERPT_MAX = 280;
export const FEED_DELETED_BODY = 'This message was deleted.';

export const FeedFilterSchema = z.enum(['all', 'unread']);
export type FeedFilter = z.infer<typeof FeedFilterSchema>;

/** What a filter or view can narrow Activity to: anything in a DM, or one kind. An item matches if any source does. */
export const FeedSourceSchema = z.enum(['dm', ...ActivityKindSchema.options]);
export type FeedSource = z.infer<typeof FeedSourceSchema>;
export const FEED_SOURCES = FeedSourceSchema.options;

export const FEED_SEARCH_MAX = 100;

/** One Activity item, with what a row needs to show it and link to it. */
export const FeedEntrySchema = z.object({
  id: z.string(),
  kind: ActivityKindSchema,
  room: z.object({
    id: z.string(),
    /** Empty for a DM. */
    name: z.string(),
    kind: RoomKindSchema,
  }),
  actor: z.object({
    id: z.string(),
    name: z.string(),
    image: z.string().nullable(),
  }),
  /** Absent for a channel add. An issue assignment carries the issue's card. */
  message: z
    .object({
      id: z.string(),
      parentId: z.string().nullable(),
      body: z.string(),
      deletedAt: z.coerce.date().nullable(),
    })
    .optional(),
  /** Set for a reaction. */
  emoji: z.string().optional(),
  /** Set for an issue assignment: the issue as it is now, not as it was when assigned. */
  issue: z
    .object({
      id: z.string(),
      key: z.string(),
      title: z.string(),
      status: IssueStatusSchema,
    })
    .optional(),
  /** What the model judged, once it did. Only mentions and replies are judged. */
  urgency: ActivityUrgencySchema.optional(),
  urgencyReason: z.string().optional(),
  readAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
});
export type FeedEntry = z.infer<typeof FeedEntrySchema>;

export const ListFeedInputSchema = z.object({
  filter: FeedFilterSchema,
  /** Empty or absent shows every source. */
  sources: z.array(FeedSourceSchema).max(FEED_SOURCES.length).optional(),
  /** Matches the message, the actor's name, or the channel's name, ignoring case. */
  q: z.string().trim().max(FEED_SEARCH_MAX).optional(),
  /** The oldest entry already loaded. The page ends just before it. */
  before: z.string().optional(),
  limit: z.number().int().min(1).max(FEED_PAGE_MAX).optional(),
});

export const ListFeedOutputSchema = z.object({
  /** Newest first. */
  entries: z.array(FeedEntrySchema),
  hasMore: z.boolean(),
});
export type ListFeedOutput = z.infer<typeof ListFeedOutputSchema>;

export const MarkFeedReadInputSchema = z.object({
  ids: z.array(z.string()).min(1).max(FEED_PAGE_MAX),
});

/**
 * One row of the `feed` stream: an unread item in a room the caller is still in, or an issue assignment the
 * caller can still see, read or not. `issueRevision` is the assigned issue's revision, so an edit, a deletion
 * or lost access changes the rows without the stream carrying any of the issue's content.
 */
export const FeedStreamRowSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  createdAt: z.coerce.date(),
  readAt: z.coerce.date().nullable(),
  issueRevision: z.coerce.number().nullable(),
});
export type FeedStreamRow = z.infer<typeof FeedStreamRowSchema>;

/** What the model returns: a rating per message label. */
export const ModelUrgencySchema = z.object({
  items: z.array(
    z.object({
      label: z.string().describe('The label of the message, such as "m3".'),
      urgency: ActivityUrgencySchema,
      reason: z
        .string()
        .describe(
          `Why, in at most ${URGENCY_REASON_MAX} characters, such as "Asks you a direct question".`
        ),
    })
  ),
});
export type ModelUrgency = z.infer<typeof ModelUrgencySchema>;
