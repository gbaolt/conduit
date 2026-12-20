'use client';

import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Input } from '@conduit/ui/components/input';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { IssueStatusIcon } from '@/features/issues/components/issue-status-icon';
import { issueStatusLabels } from '@/features/issues/lib/issue-fields';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { issueQuery } from '@/services/issues/queries';

/** The shape `issues.get` accepts for a key, so a half-typed key never reaches the server. */
const ISSUE_KEY = /^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$/;

const issueKeyOf = (text: string) => {
  const key = text.trim().toUpperCase();
  return ISSUE_KEY.test(key) ? key : null;
};

function CanvasIssuePickerDialogResult({
  issueKey,
  onPick,
}: {
  issueKey: string | null;
  onPick: (issue: Issue) => void;
}) {
  const issue = useQuery({
    ...issueQuery(issueKey ?? ''),
    enabled: issueKey !== null,
  });

  if (!issueKey) {
    return (
      <p className="text-muted-foreground px-1 py-6 text-center text-sm">
        Type an issue ID, such as ENG-42.
      </p>
    );
  }
  if (issue.isPending) {
    return (
      <div role="status" aria-label="Finding issue" className="py-2">
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  // Missing, deleted and unreadable issues answer the same, so the picker reveals nothing about them.
  if (issue.isError) {
    return (
      <Empty className="py-6">
        <EmptyHeader>
          <EmptyTitle>No issue {issueKey}</EmptyTitle>
          <EmptyDescription>
            Check the ID, or ask for access to its channel.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <Button
      variant="ghost"
      aria-label={`Embed ${issue.data.key}`}
      onClick={() => onPick(issue.data)}
      className="-mx-2 h-auto justify-start gap-2 px-2 py-2 text-left font-normal whitespace-normal"
    >
      <IssueStatusIcon status={issue.data.status} />
      <span className="text-muted-foreground shrink-0 text-xs font-medium tabular-nums">
        {issue.data.key}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">
        {issue.data.title}
      </span>
      <span className="text-muted-foreground shrink-0 text-xs">
        {issueStatusLabels[issue.data.status]}
      </span>
    </Button>
  );
}

/** Opened by `/issue`: finds an issue the viewer can open by its ID, such as `ENG-42`. */
export function CanvasIssuePickerDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (issueId: string) => void;
}) {
  const [text, setText] = useState('');
  const debouncedKey = issueKeyOf(useDebouncedValue(text, 250));
  const issueKey = open ? debouncedKey : null;
  const typedKey = issueKeyOf(text);
  const { data: found, isSuccess } = useQuery({
    ...issueQuery(issueKey ?? ''),
    enabled: open && issueKey !== null,
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setText('');
    onOpenChange(nextOpen);
  };

  const pick = (issue: Issue) => {
    onPick(issue.id);
    handleOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Embed an issue</DialogTitle>
          <DialogDescription>
            Everyone sees it only if they can open its channel.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          aria-label="Issue ID"
          placeholder="ENG-42"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              isSuccess &&
              found &&
              found.key === typedKey
            )
              pick(found);
          }}
        />
        <CanvasIssuePickerDialogResult issueKey={issueKey} onPick={pick} />
      </DialogContent>
    </Dialog>
  );
}
