import { z } from 'zod';

import { ListedFileSchema } from '@/schemas/files';
import { IssueSchema } from '@/schemas/issues';
import { RoomSchema } from '@/schemas/rooms';

/** How many open issues a profile carries. `issues.total` counts the rest. */
export const PROFILE_ISSUES_MAX = 50;
/** How many files a profile carries, newest first. The Files page has the rest. */
export const PROFILE_FILES_MAX = 3;

export const ProfileInputSchema = z.object({ userId: z.string() });

export const ProfileChannelSchema = RoomSchema.pick({
  id: true,
  name: true,
  visibility: true,
  memberCount: true,
});
export type ProfileChannel = z.infer<typeof ProfileChannelSchema>;

export const ProfileIssueSchema = IssueSchema.pick({
  id: true,
  roomId: true,
  key: true,
  title: true,
  status: true,
  dueDate: true,
});
export type ProfileIssue = z.infer<typeof ProfileIssueSchema>;

/**
 * What the viewer shares with a member. It holds only what the viewer can already read, so a private channel, issue
 * or file they cannot see is left out of the lists and the totals. The member's name, role and email are in
 * `members.list`.
 */
export const ProfileSchema = z.object({
  /** Active channels that both are in, by name. Empty for a deactivated member. On the viewer's own profile, all of theirs. */
  channels: z.array(ProfileChannelSchema),
  /** Open issues assigned to the member, soonest due first and those with no due date last. */
  issues: z.object({
    items: z.array(ProfileIssueSchema),
    total: z.number().int(),
  }),
  files: z.object({
    items: z.array(ListedFileSchema),
    total: z.number().int(),
  }),
});
export type Profile = z.infer<typeof ProfileSchema>;
