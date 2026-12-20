import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { IconCircleDot } from '@tabler/icons-react';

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
