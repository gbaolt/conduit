import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { IconCircleDot, IconFilterOff } from '@tabler/icons-react';

import type { WorkspaceIssuesScope } from '@/services/issues/queries';

const emptyCopy: Record<
  WorkspaceIssuesScope,
  { title: string; description: string }
> = {
  assigned: {
    title: 'No issues assigned to you',
    description: 'Issues assigned to you in any channel show here.',
  },
  created: {
    title: 'You have not created any issues',
    description: 'Issues you create in any channel show here.',
  },
  unassigned: {
    title: 'No unassigned issues',
    description: 'Every issue in your channels has an assignee.',
  },
};

/** The view loaded and holds no issues. */
export function WorkspaceIssuesEmpty({ view }: { view: WorkspaceIssuesScope }) {
  const copy = emptyCopy[view];

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconCircleDot />
        </EmptyMedia>
        <EmptyTitle>{copy.title}</EmptyTitle>
        <EmptyDescription>{copy.description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The filters or the search match no issue in the view. The view may still hold others. */
export function WorkspaceIssuesFilteredEmpty({
  onClear,
}: {
  onClear: () => void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconFilterOff />
        </EmptyMedia>
        <EmptyTitle>No matching issues</EmptyTitle>
        <EmptyDescription>
          No issue in this view matches these filters or this search.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      </EmptyContent>
    </Empty>
  );
}
