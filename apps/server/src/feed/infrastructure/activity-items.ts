import type { ActivityKind, ActivityUrgency } from '@conduit/contract';
import type { Prisma } from '@generated/prisma/client';

import type { NewActivityItem } from '@/feed/domain/feed.repository';

export const PRISMA_KINDS = {
  mention: 'MENTION',
  thread_reply: 'THREAD_REPLY',
  reaction: 'REACTION',
  room_add: 'ROOM_ADD',
  issue_assigned: 'ISSUE_ASSIGNED',
} as const satisfies Record<ActivityKind, string>;

export const fromPrismaKind = (kind: (typeof PRISMA_KINDS)[ActivityKind]) =>
  (Object.keys(PRISMA_KINDS) as ActivityKind[]).find(
    (key) => PRISMA_KINDS[key] === kind
  )!;

export const PRISMA_URGENCY = {
  urgent: 'URGENT',
  normal: 'NORMAL',
  low: 'LOW',
} as const satisfies Record<ActivityUrgency, string>;

export const fromPrismaUrgency = (
  urgency: (typeof PRISMA_URGENCY)[ActivityUrgency]
) =>
  (Object.keys(PRISMA_URGENCY) as ActivityUrgency[]).find(
    (key) => PRISMA_URGENCY[key] === urgency
  )!;

/** Inserts the items inside the transaction of the change that caused them. A key that exists is skipped, so a repeated write is one row. */
export async function createActivityItems(
  tx: Prisma.TransactionClient,
  items: NewActivityItem[]
) {
  if (items.length === 0) return { count: 0 };
  return tx.activityItem.createMany({
    data: items.map((item) => ({ ...item, kind: PRISMA_KINDS[item.kind] })),
    skipDuplicates: true,
  });
}
