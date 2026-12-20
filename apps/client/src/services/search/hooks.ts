'use client';

import { type IssueHit, IssueHitRowSchema } from '@conduit/contract';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '@/lib/orpc';
import { useLiveRows, utcTimestamp } from '@/services/messages/live';

/**
 * Watches the issue hits on screen. Returns the ids the viewer can still read, or null until the stream
 * answers for these hits. A hit that is gone or changed refetches the search, and a gone hit should hide at
 * once, before the refetch lands. Every (re)connection delivers the full rows, so a missed change is caught.
 */
export function useLiveIssueHits(
  hits: readonly IssueHit[]
): ReadonlySet<string> | null {
  const queryClient = useQueryClient();
  const issueIds = hits.map((hit) => hit.id).sort();
  const key = issueIds.join(',');
  const [live, setLive] = useState<{
    key: string;
    ids: ReadonlySet<string>;
  } | null>(null);

  useLiveRows(
    issueIds.length > 0 ? { kind: 'issueHits', issueIds } : null,
    IssueHitRowSchema,
    (rows) => {
      const changed = new Map(
        rows.map((row) => [row.id, utcTimestamp(row.updatedAt).getTime()])
      );
      const stale = hits.some(
        (hit) => changed.get(hit.id) !== hit.updatedAt.getTime()
      );
      setLive({ key, ids: new Set(changed.keys()) });
      if (stale) {
        void queryClient.invalidateQueries({ queryKey: orpc.search.key() });
      }
    }
  );

  return live?.key === key ? live.ids : null;
}
