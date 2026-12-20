'use client';

import type { Issue } from '@conduit/contract';
import { useState } from 'react';

import { conflictOf, useUpdateIssue } from '@/services/issues/hooks';

import type { IssuePatch } from '../../lib/issue-commands';

export type IssueConflict = {
  /** The issue as the person saw it when they made the change. */
  issue: Issue;
  /** The issue that won, from the server's conflict reply. */
  current: Issue;
  patch: IssuePatch;
};

/**
 * Saves one change from the list or board against the revision the person saw. A conflict is kept for the
 * person to read; only an explicit `retry` sends the change again, against the winning revision.
 */
export function useIssueMove() {
  const { mutate } = useUpdateIssue();
  const [conflict, setConflict] = useState<IssueConflict | null>(null);

  const save = (issue: Issue, patch: IssuePatch) =>
    mutate(
      { id: issue.id, expectedRevision: issue.revision, patch },
      {
        onError: (error) => {
          const current = conflictOf(error);
          if (current) setConflict({ issue, current, patch });
        },
      }
    );

  return {
    save,
    conflict,
    dismiss: () => setConflict(null),
    retry: () => {
      if (!conflict) return;
      setConflict(null);
      save(conflict.current, conflict.patch);
    },
  };
}
