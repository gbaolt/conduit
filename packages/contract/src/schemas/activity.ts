import { z } from 'zod';

export const MarkReadInputSchema = z.object({
  roomId: z.string(),
  /** The newest message the member has seen. */
  messageId: z.string(),
});

export const MarkRoomsReadInputSchema = z.object({
  roomIds: z.array(z.string()).min(1).max(200),
});

/** A conversation, or one thread of it when `parentId` is set. */
export const ConversationKeySchema = z.object({
  roomId: z.string(),
  parentId: z.string().optional(),
});

/** A saved draft, with the device and revision of the save that wrote it. An empty body is no draft. */
export const DraftSchema = z.object({
  body: z.string(),
  deviceId: z.string(),
  revision: z.number(),
});
export type Draft = z.infer<typeof DraftSchema>;

/**
 * The longest draft the server keeps. Above `MESSAGE_BODY_MAX`, so text pasted past the send limit is still
 * saved while the member cuts it down.
 */
export const DRAFT_BODY_MAX = 16_000;

/**
 * An empty body clears the draft. `deviceId` names the browser that saved, and `revision` is its clock in ms
 * when it did, never going backward. A save older than the last one from the same device changes nothing.
 */
export const SaveDraftInputSchema = ConversationKeySchema.extend({
  body: z.string().max(DRAFT_BODY_MAX),
  deviceId: z.string().min(1).max(64),
  revision: z.number().int().nonnegative(),
});

export const HeartbeatInputSchema = z.object({
  /** True when the tab is hidden. */
  away: z.boolean(),
});

/** One row of the `sidebar` stream: the caller's view of a conversation they belong to. */
export const SidebarEntrySchema = z.object({
  roomId: z.string(),
  lastMessageAt: z.coerce.date().nullable(),
  /** When the caller joined. A conversation with no read state counts as read up to here. */
  joinedAt: z.coerce.date(),
  lastReadAt: z.coerce.date().nullable(),
  /** Whether the caller has an unsent message in the conversation itself, not in a thread. */
  hasDraft: z.boolean(),
  /** Set while the caller has the conversation muted. */
  mutedAt: z.coerce.date().nullable(),
  /** Who sent a DM's latest message. Null for a channel, an empty DM, or a deleted latest message. */
  lastAuthorId: z.string().nullable(),
  /** The Markdown of a DM's latest message, null whenever `lastAuthorId` is. */
  lastBody: z.string().nullable(),
});
export type SidebarEntry = z.infer<typeof SidebarEntrySchema>;

/** One row of the `typing` stream. `parentId` is empty for the channel itself. */
export const TypingRowSchema = z.object({
  userId: z.string(),
  parentId: z.string(),
  until: z.coerce.date(),
});
export type TypingRow = z.infer<typeof TypingRowSchema>;

/** One row of the `presence` stream. */
export const PresenceRowSchema = z.object({
  userId: z.string(),
  lastActiveAt: z.coerce.date(),
  away: z.boolean(),
});
export type PresenceRow = z.infer<typeof PresenceRowSchema>;
