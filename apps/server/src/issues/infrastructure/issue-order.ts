import type { Prisma } from '@generated/prisma/client';

import { issueError } from '../domain/issue-errors';

export const issueOrder = [
  { rank: 'asc' },
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.IssueOrderByWithRelationInput[];

type OrderedIssue = { rank: number; createdAt: Date; id: string };

export function rankBetween(lower: number | null, upper: number | null) {
  let rank: number;
  if (lower === null) rank = (upper ?? 1024) - 1024;
  else if (upper === null) rank = lower + 1024;
  else rank = lower / 2 + upper / 2;
  return Number.isFinite(rank) &&
    (lower === null || rank > lower) &&
    (upper === null || rank < upper)
    ? rank
    : null;
}

export function issueSide(
  issue: OrderedIssue,
  side: 'before' | 'after'
): Prisma.IssueWhereInput {
  const rank = side === 'after' ? { gt: issue.rank } : { lt: issue.rank };
  const createdAt =
    side === 'after' ? { lt: issue.createdAt } : { gt: issue.createdAt };
  const id = side === 'after' ? { lt: issue.id } : { gt: issue.id };
  return {
    OR: [
      { rank },
      { rank: issue.rank, createdAt },
      { rank: issue.rank, createdAt: issue.createdAt, id },
    ],
  };
}

export function issueCursor(issue: OrderedIssue) {
  return Buffer.from(
    JSON.stringify([issue.rank, issue.createdAt.toISOString(), issue.id])
  ).toString('base64url');
}

export function issueCursorWhere(cursor?: string): Prisma.IssueWhereInput {
  if (!cursor) return {};
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString()
    );
    if (!Array.isArray(parsed)) throw new Error('cursor');
    // Old cursors use the migration's timestamp rank.
    const [rank, time, id] =
      parsed.length === 2
        ? [-new Date(parsed[0]).getTime(), ...parsed]
        : parsed;
    if (
      (parsed.length !== 2 && parsed.length !== 3) ||
      typeof rank !== 'number' ||
      !Number.isFinite(rank) ||
      typeof time !== 'string' ||
      typeof id !== 'string' ||
      !id
    )
      throw new Error('cursor');
    const createdAt = new Date(time);
    if (!Number.isFinite(createdAt.getTime())) throw new Error('cursor');
    return issueSide({ rank, createdAt, id }, 'after');
  } catch {
    throw issueError('NOT_FOUND');
  }
}
