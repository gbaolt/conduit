import type { WorkspaceRole } from '@conduit/contract';

const ROLES: Record<WorkspaceRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};

const monthDay = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
});
const monthDayYear = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

/** "Admin, joined December 14", with the year once it is not this one. */
export function joinedLabel(
  role: WorkspaceRole,
  joinedAt: Date,
  now = new Date()
) {
  let when = monthDayYear.format(joinedAt);
  if (joinedAt.getFullYear() === now.getFullYear()) {
    when = monthDay.format(joinedAt);
  }
  if (joinedAt.toDateString() === now.toDateString()) when = 'today';
  return `${ROLES[role]}, joined ${when}`;
}

export const peopleLabel = (count: number) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'}`;
