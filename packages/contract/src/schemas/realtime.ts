import { z } from 'zod';

import {
  CanvasIdInputSchema,
  CanvasYjsWatermarkSchema,
} from '@/schemas/canvases';
import { SEARCH_LIMIT_MAX } from '@/schemas/search';

/** The streams a client may ask to seal. The server owns the SQL for each. */
export const LiveStreamSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('conversation'),
    roomId: z.string(),
    /** Rows changed at or after this time arrive live. Fixed for a subscription, so a renewal seals the same query. */
    since: z.coerce.date(),
  }),
  z.object({
    kind: z.literal('thread'),
    roomId: z.string(),
    /** The thread's root. The stream carries the root and its replies. */
    parentId: z.string(),
    since: z.coerce.date(),
  }),
  /** Who is typing in a conversation, other than the caller. Rows from `since` on arrive live. */
  z.object({
    kind: z.literal('typing'),
    roomId: z.string(),
    since: z.coerce.date(),
  }),
  /** The caller's conversations with their read state and drafts. */
  z.object({ kind: z.literal('sidebar') }),
  /** Every member of the workspace with their last heartbeat. */
  z.object({ kind: z.literal('presence') }),
  /** The caller's unread Activity items in rooms they are still in, and the issue assignments they can see. */
  z.object({ kind: z.literal('feed') }),
  /**
   * Which of these issues, shown as search hits, the caller can still read, with when each last changed.
   * Carries no content, so an open search can drop a deleted or hidden issue and refetch an edited one.
   */
  z.object({
    kind: z.literal('issueHits'),
    issueIds: z.array(z.string().min(1)).min(1).max(SEARCH_LIMIT_MAX),
  }),
  CanvasIdInputSchema.extend({
    kind: z.literal('canvasYjs'),
    after: CanvasYjsWatermarkSchema,
  }),
  /** Who is on a canvas, other than the caller. Rows from `since` on arrive live. */
  CanvasIdInputSchema.extend({
    kind: z.literal('canvasAwareness'),
    since: z.coerce.date(),
  }),
  CanvasIdInputSchema.extend({ kind: z.literal('canvasActivity') }),
]);
export type LiveStream = z.infer<typeof LiveStreamSchema>;

/** The one row of the `canvasActivity` stream. Each counter rises on every comment or version write. */
export const CanvasActivityRowSchema = z.object({
  commentsRevision: z.number(),
  versionsRevision: z.number(),
});
export type CanvasActivityRow = z.infer<typeof CanvasActivityRowSchema>;

/** One row of the `issueHits` stream: a hit the caller can still read. */
export const IssueHitRowSchema = z.object({
  id: z.string(),
  updatedAt: z.string(),
});
export type IssueHitRow = z.infer<typeof IssueHitRowSchema>;

export const SealInputSchema = z.object({ stream: LiveStreamSchema });

export const SealedStreamSchema = z.object({
  capability: z.string(),
  queryFingerprint: z.string(),
  /** Unix milliseconds. */
  expiresAt: z.number(),
  /** The Realtime WebSocket endpoint. */
  url: z.string(),
});
export type SealedStream = z.infer<typeof SealedStreamSchema>;
