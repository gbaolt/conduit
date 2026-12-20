'use client';

import type { Issue } from '@conduit/contract';
import { useState } from 'react';

import { conflictOf, useUpdateIssue } from '@/services/issues/hooks';

import type { IssuePatch } from '../../lib/issue-commands';

export type IssueConflict = {
  /** The issue that won, from the server's conflict reply. */
  current: Issue;
  patch: IssuePatch;
};

/**
 * Saves one change from the list or board against the revision the person saw. Conflicts are queued per issue
 * for the person to read; only an explicit `retry` sends the change again, against the winning revision.
 */
export function useIssueMove() {
  const { mutateAsync } = useUpdateIssue();
  const [conflicts, setConflicts] = useState<IssueConflict[]>([]);

  const save = (issue: Issue, patch: IssuePatch) => {
    void mutateAsync({
      id: issue.id,
      expectedRevision: issue.revision,
      patch,
    }).catch((error: unknown) => {
      const current = conflictOf(error);
      if (!current) return;
      setConflicts((queue) => [
        ...queue.filter((each) => each.current.id !== current.id),
        { current, patch },
      ]);
    });
  };

  const conflict = conflicts[0] ?? null;

  const drop = (id: string) =>
    setConflicts((queue) => queue.filter((each) => each.current.id !== id));

  return {
    save,
    conflict,
    dismiss: () => {
      if (conflict) drop(conflict.current.id);
    },
    retry: () => {
      if (!conflict) return;
      drop(conflict.current.id);
      save(conflict.current, conflict.patch);
    },
  };
}
