import { z } from 'zod';

import {
  CHANNEL_NAME_MAX,
  hasNonLatinLetters,
  toChannelName,
} from '@/lib/names';

export const ChannelVisibilitySchema = z.enum(['public', 'private']);
export type ChannelVisibility = z.infer<typeof ChannelVisibilitySchema>;

export const RoomRoleSchema = z.enum(['manager', 'member']);
export type RoomRole = z.infer<typeof RoomRoleSchema>;

/** Who a channel permission lets through. `managers` means channel managers and workspace admins. */
export const ChannelAudienceSchema = z.enum(['everyone', 'managers']);
export type ChannelAudience = z.infer<typeof ChannelAudienceSchema>;

/** Who may write what in a channel. A DM is always `everyone`. */
export const ChannelPermissionsSchema = z.object({
  /** Start a message in the channel. */
  post: ChannelAudienceSchema,
  /** Reply in a thread. */
  reply: ChannelAudienceSchema,
  /** Use @channel and @here. */
  mentionEveryone: ChannelAudienceSchema,
  /** Add, remove, hide, and reorder tabs. */
  tabs: ChannelAudienceSchema,
});
export type ChannelPermissions = z.infer<typeof ChannelPermissionsSchema>;

export const NotifyLevelSchema = z.enum(['all', 'mentions', 'nothing']);
export type NotifyLevel = z.infer<typeof NotifyLevelSchema>;

export const ChannelNameSchema = z
  .string()
  .min(1, 'Enter a channel name.')
  .max(CHANNEL_NAME_MAX, `Use ${CHANNEL_NAME_MAX} characters or fewer.`)
  .refine(
    (name) => !hasNonLatinLetters(name),
    'Use Latin letters. Accents are fine.'
  )
  .refine(
    (name) => name === toChannelName(name),
    'Use lowercase letters, numbers, hyphens, and underscores.'
  );

/** A room is a channel or a DM. A DM has no name, no managers, and members chosen when it opens. */
export const RoomKindSchema = z.enum(['channel', 'dm']);
export type RoomKind = z.infer<typeof RoomKindSchema>;

/** The viewer's own settings on a room they belong to. */
export const RoomMembershipSchema = z.object({
  role: RoomRoleSchema,
  starredAt: z.coerce.date().nullable(),
  sectionId: z.string().nullable(),
  /** Null means the default for the room's kind. See `effectiveNotify`. */
  notify: NotifyLevelSchema.nullable(),
  mutedAt: z.coerce.date().nullable(),
  /** Set while the member has closed a DM. The DM counts as open again once a message arrives after it. */
  closedAt: z.coerce.date().nullable(),
});
export type RoomMembership = z.infer<typeof RoomMembershipSchema>;

export const RoomSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  kind: RoomKindSchema,
  /** Empty for a DM. */
  name: z.string(),
  topic: z.string().nullable(),
  description: z.string().nullable(),
  visibility: ChannelVisibilitySchema,
  permissions: ChannelPermissionsSchema,
  isDefault: z.boolean(),
  archivedAt: z.coerce.date().nullable(),
  memberCount: z.number().int(),
  createdById: z.string().nullable(),
  createdAt: z.coerce.date(),
  membership: RoomMembershipSchema.nullable(),
  archivedByName: z.string().nullable(),
  issuePrefix: z.string().nullable().optional(),
});
export type Room = z.infer<typeof RoomSchema>;

export const RoomIdInputSchema = z.object({ roomId: z.string() });

/** A null `level` goes back to the default for the room's kind. */
export const SetRoomNotifyInputSchema = z.object({
  roomId: z.string(),
  level: NotifyLevelSchema.nullable(),
});

export const RoomMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role: RoomRoleSchema,
  joinedAt: z.coerce.date(),
});
export type RoomMember = z.infer<typeof RoomMemberSchema>;
