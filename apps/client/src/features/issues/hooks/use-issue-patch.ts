'use client';

import type { Issue, UpdateIssueInput } from '@conduit/contract';

import { useUpdateIssue } from '@/services/issues/hooks';

/** Saves one change against the revision on screen. A conflict is handled by the hook, never retried here. */
export function useIssuePatch(issue: Issue) {
  const { mutate } = useUpdateIssue();

  return (
    patch: UpdateIssueInput['patch'],
    expectedRevision = issue.revision,
    onSettled?: () => void
  ) => {
    const input = { id: issue.id, expectedRevision, patch };
    if (onSettled) mutate(input, { onSettled });
    else mutate(input);
  };
}
