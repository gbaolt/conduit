'use client';

import type { Issue } from '@conduit/contract';
import { cn } from '@conduit/ui/lib/utils';
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useIssueMove } from '../../hooks/use-issue-move';
import {
  issueCommandOf,
  type IssueDirection,
  type IssueField,
  type IssueLayout,
  type IssuePatch,
} from '../../lib/issue-commands';
import { IssueCommandMenu } from './issue-command-menu';
import { IssueConflictDialog } from './issue-conflict-dialog';

const ITEM = '[data-issue-key]';
const COLUMN = '[data-issue-column]';

export const issueSelector = (key: string) =>
  `[data-issue-key="${CSS.escape(key)}"]`;

const visible = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>(ITEM)].filter(
    (el) => !el.closest('[hidden],[inert]')
  );

/** The issue a focus command lands on, read from the page so collapsed groups and filtered columns are skipped. */
function neighbour(
  root: HTMLElement,
  from: HTMLElement,
  direction: IssueDirection
) {
  const step =
    direction === 'previous' || direction === 'up' || direction === 'left'
      ? -1
      : 1;
  const column = from.closest<HTMLElement>(COLUMN);
  if (direction === 'next' || direction === 'previous' || !column) {
    const items = visible(root);
    return items[items.indexOf(from) + step];
  }
  const inColumn = visible(column);
  const index = inColumn.indexOf(from);
  if (direction === 'up' || direction === 'down') return inColumn[index + step];
  const columns = [...root.querySelectorAll<HTMLElement>(COLUMN)];
  for (
    let at = columns.indexOf(column) + step;
    at >= 0 && at < columns.length;
    at += step
  ) {
    const items = visible(columns[at]!);
    if (items.length) return items[Math.min(index, items.length - 1)];
  }
  return undefined;
}

type IssueScope = {
  save: (issue: Issue, patch: IssuePatch) => void;
};

const IssueScopeContext = createContext<IssueScope | null>(null);

export function useIssueScope() {
  const scope = use(IssueScopeContext);
  if (!scope) throw new Error('Use issue scope inside IssueCommandScope.');
  return scope;
}

/**
 * Keyboard commands for a list or board of issues. J, K and the arrows move focus, Enter opens, and S, P, A and L
 * change status, priority, assignee and labels. Keys count only on a focused issue itself, never while typing,
 * in an editor, inside a popup or with a modifier. Focus returns to the issue after a change moves it.
 */
export function IssueCommandScope({
  issues,
  layout,
  canEdit,
  onOpen,
  className,
  children,
}: {
  issues: Issue[];
  layout: IssueLayout;
  /** Omit to read access per active issue, for lists that span channels. */
  canEdit?: boolean;
  onOpen: (key: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const restore = useRef<string | null>(null);
  const [command, setCommand] = useState<{
    key: string;
    field: IssueField;
  } | null>(null);
  const move = useIssueMove();
  const commandIssue =
    command && issues.find((each) => each.key === command.key);
  if (command && !commandIssue) setCommand(null);

  // A change can move the issue to another group or column, which renders a new element: focus it again.
  useLayoutEffect(() => {
    const key = restore.current;
    const root = ref.current;
    if (!key || !root) return;
    if (!issues.some((each) => each.key === key)) {
      restore.current = null;
      return;
    }
    const focused = document.activeElement;
    const el = root.querySelector<HTMLElement>(issueSelector(key));
    if (!el) return;
    if (focused === el) {
      restore.current = null;
      return;
    }
    if (focused && focused !== document.body) {
      if (root.contains(focused)) restore.current = null;
      return;
    }
    el.focus();
    restore.current = null;
  });

  const save = (issue: Issue, patch: IssuePatch) => {
    restore.current = issue.key;
    move.save(issue, patch);
  };

  const closeCommand = useCallback(() => setCommand(null), []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const root = ref.current;
    const target = event.target as HTMLElement;
    const key = target.dataset.issueKey;
    if (
      event.defaultPrevented ||
      !key ||
      target.hasAttribute('data-moving') ||
      !root?.contains(target)
    )
      return;
    const action = issueCommandOf(event.nativeEvent, layout);
    if (!action) return;
    if (action.type === 'open') {
      // A button opens itself on Enter.
      if (target.tagName === 'BUTTON') return;
      onOpen(key);
    } else if (action.type === 'focus') {
      neighbour(root, target, action.direction)?.focus();
    } else {
      if (canEdit === false) return;
      setCommand({ key, field: action.field });
    }
    event.preventDefault();
  };

  return (
    <IssueScopeContext value={{ save }}>
      <div
        ref={ref}
        className={cn('contents', className)}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      {commandIssue && command && (
        <IssueCommandMenu
          issue={commandIssue}
          field={command.field}
          canEdit={canEdit}
          anchor={issueSelector(command.key)}
          onSave={save}
          onClose={closeCommand}
        />
      )}
      <IssueConflictDialog
        conflict={move.conflict}
        canRetry={canEdit !== false}
        onRetry={() => {
          if (move.conflict) restore.current = move.conflict.current.key;
          move.retry();
        }}
        onDismiss={() => {
          if (move.conflict) restore.current = move.conflict.current.key;
          move.dismiss();
        }}
        onReview={onOpen}
      />
    </IssueScopeContext>
  );
}
