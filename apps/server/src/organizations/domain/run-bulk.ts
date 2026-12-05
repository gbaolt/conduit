import type { BulkResult, BulkSkipReason } from '@conduit/contract';

import { bulkSkipReason } from './bulk-skip-reason';

const CONCURRENCY = 5;

export async function runBulk(
  ids: string[],
  step: (id: string) => Promise<BulkSkipReason | null>
): Promise<BulkResult> {
  const unique = [...new Set(ids)];
  const result: BulkResult = { done: [], skipped: [] };
  for (let start = 0; start < unique.length; start += CONCURRENCY) {
    const outcomes = await Promise.allSettled(
      unique.slice(start, start + CONCURRENCY).map(async (id) => {
        try {
          return { id, reason: await step(id) };
        } catch (error) {
          return { id, reason: bulkSkipReason(error) };
        }
      })
    );
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') throw outcome.reason;
      const { id, reason } = outcome.value;
      if (reason) result.skipped.push({ id, reason });
      else result.done.push(id);
    }
  }
  return result;
}
