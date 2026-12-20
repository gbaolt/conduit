import type { Issue } from '@conduit/contract';
import { Input } from '@conduit/ui/components/input';
import { Textarea } from '@conduit/ui/components/textarea';

import { useIssueDraft } from './use-issue-draft';
import { useIssuePatch } from './use-issue-patch';

const quiet =
  'hover:border-input focus-visible:border-ring border-transparent bg-transparent dark:bg-transparent';

export function IssueDetailTitle({
  issue,
  canEdit,
}: {
  issue: Issue;
  canEdit: boolean;
}) {
  const patch = useIssuePatch(issue);
  const { save, ...draft } = useIssueDraft({
    revision: issue.revision,
    value: issue.title,
    required: true,
    onSave: (title, seen, done) => patch({ title }, seen, done),
  });

  return (
    <Input
      aria-label="Title"
      readOnly={!canEdit}
      className={`h-auto px-2 py-1 text-lg font-semibold md:text-lg ${quiet}`}
      onKeyDown={(event) => event.key === 'Enter' && save()}
      {...draft}
    />
  );
}

export function IssueDetailDescription({
  issue,
  canEdit,
}: {
  issue: Issue;
  canEdit: boolean;
}) {
  const patch = useIssuePatch(issue);
  const { save: _save, ...draft } = useIssueDraft({
    revision: issue.revision,
    value: issue.description,
    onSave: (description, seen, done) => patch({ description }, seen, done),
  });

  return (
    <Textarea
      aria-label="Description"
      placeholder="Add a description"
      readOnly={!canEdit}
      className={quiet}
      {...draft}
    />
  );
}
