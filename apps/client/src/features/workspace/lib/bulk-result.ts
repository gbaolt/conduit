import type { BulkResult, BulkSkipReason } from '@conduit/contract';

const reasonLabels: Record<BulkSkipReason, string> = {
  not_found: 'not found',
  owner: 'owner',
  self: 'self',
  last_owner: 'last owner',
  forbidden: 'not allowed',
};

/** "Deactivated 2" or "Deactivated 2, skipped 3 (2 owner, 1 self)", the most common reason first. */
export function bulkResultMessage(result: BulkResult, verb: string) {
  const done = `${verb} ${result.done.length}`;
  if (result.skipped.length === 0) return done;

  const counts = new Map<BulkSkipReason, number>();
  for (const { reason } of result.skipped) {
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const groups = [...counts].sort(([, a], [, b]) => b - a);
  const reasons = groups
    .map(([reason, count]) =>
      groups.length === 1
        ? reasonLabels[reason]
        : `${count} ${reasonLabels[reason]}`
    )
    .join(', ');

  return `${done}, skipped ${result.skipped.length} (${reasons})`;
}
