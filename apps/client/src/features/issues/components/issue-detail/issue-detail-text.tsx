import type { Issue } from '@conduit/contract';
import { Textarea } from '@conduit/ui/components/textarea';
import { cn } from '@conduit/ui/lib/utils';

import { useIssueDraft } from './use-issue-draft';
import { useIssuePatch } from './use-issue-patch';

const quiet = (canEdit: boolean) =>
  cn(
    'focus-visible:border-ring border-transparent bg-transparent dark:bg-transparent',
    canEdit && 'hover:border-input'
  );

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
    <Textarea
      rows={1}
      aria-label="Title"
      readOnly={!canEdit}
      className={cn(
        'field-sizing-content min-h-0 resize-none px-2 py-1 text-lg font-semibold md:text-lg',
        quiet(canEdit)
      )}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          save();
        }
      }}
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
      placeholder={canEdit ? 'Add a description' : undefined}
      readOnly={!canEdit}
      className={quiet(canEdit)}
      {...draft}
    />
  );
}
