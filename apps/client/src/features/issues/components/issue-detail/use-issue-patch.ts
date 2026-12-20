import type { Issue, UpdateIssueInput } from '@conduit/contract';

import { useUpdateIssue } from '@/services/issues/hooks';

/** Saves one change against the revision on screen. A conflict is handled by the hook, never retried here. */
export function useIssuePatch(issue: Issue) {
  const { mutate } = useUpdateIssue();

  return (patch: UpdateIssueInput['patch']) =>
    mutate({ id: issue.id, expectedRevision: issue.revision, patch });
}
