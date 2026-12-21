import { Button } from '@conduit/ui/components/button';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@conduit/ui/components/toggle-group';
import {
  IconLayoutKanban,
  IconList,
  IconLock,
  IconPlus,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';

import { ISSUE_VIEWS, type IssueView } from './use-issue-filters';

/** The bar under the room tabs: filters on the left, the view and New issue on the right. It renders before the issues load. */
export function IssuesTabToolbar({
  filter,
  view,
  onViewChange,
  canCreate,
  onNew,
}: {
  filter: ReactNode;
  view: IssueView;
  onViewChange: (view: IssueView) => void;
  canCreate: boolean;
  onNew: () => void;
}) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4 sm:px-6">
      {filter}
      <div className="ml-auto flex items-center gap-2">
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={0}
          aria-label="View"
          value={[view]}
          onValueChange={([next]) => {
            const picked = ISSUE_VIEWS.find((each) => each === next);
            if (picked) onViewChange(picked);
          }}
        >
          <ToggleGroupItem value="list">
            <IconList data-icon="inline-start" />
            List
          </ToggleGroupItem>
          <ToggleGroupItem value="board">
            <IconLayoutKanban data-icon="inline-start" />
            Board
          </ToggleGroupItem>
        </ToggleGroup>
        {canCreate && (
          <Button
            size="sm"
            // The inline-start icon padding would push the lone icon off centre.
            className="max-sm:size-8 max-sm:gap-0 max-sm:px-0 max-sm:has-data-[icon=inline-start]:ps-0"
            onClick={onNew}
            aria-label="New issue"
          >
            <IconPlus data-icon="inline-start" />
            <span className="max-sm:sr-only">New issue</span>
          </Button>
        )}
      </div>
    </div>
  );
}

export function IssuesTabArchivedBanner() {
  return (
    <p className="bg-muted/50 text-muted-foreground flex shrink-0 items-center gap-2 border-b px-4 py-2 text-sm sm:px-6">
      <IconLock aria-hidden className="size-4" />
      This channel is archived. Issues are read only.
    </p>
  );
}
