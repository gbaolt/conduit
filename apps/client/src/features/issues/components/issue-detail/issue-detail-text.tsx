import { type Issue, IssueFieldsSchema } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { Textarea } from '@conduit/ui/components/textarea';
import { cn } from '@conduit/ui/lib/utils';
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { useIssueDraft } from '../../hooks/use-issue-draft';
import { useIssuePatch } from '../../hooks/use-issue-patch';

const titleRule = IssueFieldsSchema.shape.title;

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
    validate: (next) => titleRule.safeParse(next).success,
    onSave: (title, seen, done) => patch({ title }, seen, done),
  });
  const parsedTitle = titleRule.safeParse(draft.value);
  const titleError =
    !parsedTitle.success && draft.value.trim() !== ''
      ? (parsedTitle.error.issues[0]?.message ?? null)
      : null;

  return (
    <div className="flex flex-col">
      <Textarea
        rows={1}
        aria-label="Title"
        aria-invalid={Boolean(titleError) || undefined}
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
      {titleError && (
        <p role="alert" className="text-destructive px-2 text-xs">
          {titleError}
        </p>
      )}
    </div>
  );
}

/** A long description shows three lines until Show more. Focus shows all of it for editing. */
export function IssueDetailDescription({
  issue,
  canEdit,
}: {
  issue: Issue;
  canEdit: boolean;
}) {
  const patch = useIssuePatch(issue);
  const {
    save: _save,
    onBlur,
    ...draft
  } = useIssueDraft({
    revision: issue.revision,
    value: issue.description,
    onSave: (description, seen, done) => patch({ description }, seen, done),
  });
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const clamped = !expanded && !focused;

  // Only layout knows whether the text wraps past three lines.
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (clamped && textarea)
      setOverflowing(textarea.scrollHeight > textarea.clientHeight + 1);
  }, [clamped, draft.value]);

  return (
    <div className="flex flex-col items-start">
      <Textarea
        ref={ref}
        id={id}
        rows={1}
        aria-label="Description"
        placeholder={canEdit ? 'Add a description' : undefined}
        readOnly={!canEdit}
        className={cn(
          'min-h-0',
          clamped && 'max-h-[calc(3lh+1rem)] overflow-hidden',
          quiet(canEdit)
        )}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur();
        }}
        {...draft}
      />
      {(expanded || (clamped && overflowing)) && (
        <Button
          variant="link"
          size="xs"
          aria-controls={id}
          aria-expanded={expanded}
          className="text-muted-foreground px-2.5"
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      )}
    </div>
  );
}
