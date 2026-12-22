'use client';

import { SEARCH_TEXT_MAX } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@conduit/ui/components/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Kbd } from '@conduit/ui/components/kbd';
import { Skeleton } from '@conduit/ui/components/skeleton';
import {
  IconAlertCircle,
  IconCircleDot,
  IconCornerDownLeft,
  IconSearchOff,
} from '@tabler/icons-react';
import { type ReactNode, useState } from 'react';

import { IssueStatusIcon } from '@/features/issues/components/issue-status-icon';
import { issueStatusLabels } from '@/features/issues/lib/issue-fields';

import {
  type CanvasIssueOption,
  type CanvasIssuePickerList,
  useCanvasIssuePicker,
} from '../hooks/use-canvas-issue-picker';

const SEARCH_LABEL = 'Search issues by title or ID';

function CanvasIssuePickerDialogSkeleton() {
  return (
    <div role="status" aria-label="Finding issues" className="p-1">
      {['w-56', 'w-40', 'w-64', 'w-48'].map((width) => (
        <div key={width} className="flex h-9 items-center gap-2 px-2">
          <Skeleton className="size-4 rounded-full" />
          <Skeleton className="h-3 w-12" />
          <Skeleton className={`h-3 ${width}`} />
        </div>
      ))}
    </div>
  );
}

function CanvasIssuePickerDialogEmpty({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}

/** What stands in for the rows, or null when there are rows to list. */
function CanvasIssuePickerDialogState({
  list,
}: {
  list: CanvasIssuePickerList;
}) {
  if (list.kind === 'loading') return <CanvasIssuePickerDialogSkeleton />;
  if (list.kind === 'error')
    return (
      <CanvasIssuePickerDialogEmpty
        icon={<IconAlertCircle />}
        title="Couldn't load issues"
        description="Check your connection, then try again."
      >
        <Button variant="outline" size="sm" onClick={list.retry}>
          Retry
        </Button>
      </CanvasIssuePickerDialogEmpty>
    );
  if (list.issues.length > 0) return null;
  // Missing and unreadable issues read the same, so the picker reveals nothing about them.
  return list.source === 'search' ? (
    <CanvasIssuePickerDialogEmpty
      icon={<IconSearchOff />}
      title="No issues found"
      description="Try other words, or ask for access to the issue's channel."
    />
  ) : (
    <CanvasIssuePickerDialogEmpty
      icon={<IconCircleDot />}
      title="No open issues assigned to you"
      description="Search for any issue by title or ID."
    />
  );
}

function CanvasIssuePickerDialogItem({
  issue,
  onSelect,
}: {
  issue: CanvasIssueOption;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={issue.id}
      label={`${issue.key} ${issue.title}`}
      onSelect={onSelect}
      // A row is never checked, so its title takes the space of the check icon.
      className="h-9 [&>svg:last-child]:hidden"
    >
      <IssueStatusIcon status={issue.status} />
      <span className="text-muted-foreground shrink-0 text-xs font-medium tabular-nums">
        {issue.key}
      </span>
      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      <span className="sr-only">, {issueStatusLabels[issue.status]}</span>
    </CommandItem>
  );
}

/** The highlighted issue's channel and status, and what Enter does. It keeps its height with nothing highlighted. */
function CanvasIssuePickerDialogFooter({
  issue,
}: {
  issue: CanvasIssueOption | undefined;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t px-4 text-xs font-medium">
      {issue && (
        <>
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            {issue.channel && `#${issue.channel} · `}
            {issueStatusLabels[issue.status]}
          </span>
          <span className="flex shrink-0 items-center gap-2 max-sm:hidden">
            Embed
            <Kbd>
              <IconCornerDownLeft />
            </Kbd>
          </span>
        </>
      )}
    </div>
  );
}

/** Opened by `/issue`: lists the viewer's open issues, and searches every issue they can read by title or ID. */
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
  // The row the viewer moved to. Until they move, the first row is highlighted.
  const [movedTo, setMovedTo] = useState<string | null>(null);
  const { list, settled } = useCanvasIssuePicker(text, open);
  const issues = list.kind === 'issues' ? list.issues : [];
  const highlighted = issues.find(({ id }) => id === movedTo) ?? issues[0];

  const search = (nextText: string) => {
    setText(nextText);
    setMovedTo(null);
  };
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) search('');
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-3 overflow-hidden px-0 pb-0 sm:max-w-lg">
        <DialogHeader className="px-4">
          <DialogTitle>Embed an issue</DialogTitle>
          <DialogDescription>
            Everyone sees it only if they can open its channel.
          </DialogDescription>
        </DialogHeader>
        <Command
          className="min-w-0 p-0"
          value={highlighted?.id ?? null}
          onValueChange={(id, { reason }) => {
            // Typing and leaving rows also report a highlight, picked from the rows of the previous query.
            if (reason !== 'input-change' && reason !== 'item-removed')
              setMovedTo(id);
          }}
          query={text}
          onQueryChange={search}
          // The server matches and ranks.
          filter={false}
        >
          <div className="px-3">
            <CommandInput
              autoFocus
              aria-label={SEARCH_LABEL}
              placeholder={SEARCH_LABEL}
              maxLength={SEARCH_TEXT_MAX}
              onKeyDown={(event) => {
                // The rows still answer the previous query, so Enter would embed an issue nobody asked for.
                if (event.key === 'Enter' && !settled) event.preventDefault();
              }}
            />
          </div>
          {/* One height in every state, so the centred dialog never moves while typing. */}
          <div className="h-72 px-3 pt-1">
            <CanvasIssuePickerDialogState list={list} />
            <CommandList
              aria-label="Issues"
              className="max-h-full"
              hidden={issues.length === 0}
            >
              {issues.length > 0 && (
                <CommandGroup
                  heading={
                    list.kind === 'issues' && list.source === 'assigned'
                      ? 'Assigned to you'
                      : 'Issues'
                  }
                >
                  {issues.map((issue) => (
                    <CanvasIssuePickerDialogItem
                      key={issue.id}
                      issue={issue}
                      onSelect={() => {
                        onPick(issue.id);
                        handleOpenChange(false);
                      }}
                    />
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </div>
          <CanvasIssuePickerDialogFooter issue={highlighted} />
        </Command>
      </DialogContent>
    </Dialog>
  );
}
