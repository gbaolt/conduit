import type { Issue, IssueStatus } from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@conduit/ui/components/collapsible';
import { cn } from '@conduit/ui/lib/utils';
import { IconChevronDown } from '@tabler/icons-react';

import { groupIssuesByStatus, issueStatusLabels } from '../../lib/issue-fields';
import { IssueStatusIcon } from '../issue-status-icon';
import { IssueListRow } from './issue-list-row';

function IssueListGroup({
  status,
  issues,
  selectedKey,
  onOpen,
}: {
  status: IssueStatus;
  issues: Issue[];
  selectedKey: string | null;
  onOpen: (key: string) => void;
}) {
  return (
    <Collapsible defaultOpen>
      <CollapsibleTrigger
        className={cn(
          buttonVariants({ variant: 'ghost' }),
          'bg-muted/50 group/group focus-visible:ring-ring h-9 w-full justify-start gap-2 rounded-none border-b px-6 focus-visible:ring-2 focus-visible:ring-inset active:not-aria-[haspopup]:scale-none'
        )}
      >
        <IconChevronDown
          aria-hidden
          className="text-muted-foreground -rotate-90 transition-transform group-aria-expanded/group:rotate-0"
        />
        <IssueStatusIcon status={status} />
        {issueStatusLabels[status]}
        <span className="text-muted-foreground tabular-nums">
          {issues.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {issues.map((issue) => (
          <IssueListRow
            key={issue.id}
            issue={issue}
            selected={issue.key === selectedKey}
            onOpen={onOpen}
          />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The issues grouped by status, open work first. Every group starts expanded. */
export function IssueList({
  issues,
  selectedKey,
  onOpen,
}: {
  issues: Issue[];
  selectedKey: string | null;
  onOpen: (key: string) => void;
}) {
  return (
    <>
      {groupIssuesByStatus(issues).map((group) => (
        <IssueListGroup
          key={group.status}
          {...group}
          selectedKey={selectedKey}
          onOpen={onOpen}
        />
      ))}
    </>
  );
}
