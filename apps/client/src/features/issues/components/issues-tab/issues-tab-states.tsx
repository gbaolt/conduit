import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import {
  IconCircleDot,
  IconFilterOff,
  IconPlus,
  IconToggleLeft,
} from '@tabler/icons-react';

/** The channel has Issues on and no issues yet. */
export function IssuesTabEmpty({
  roomName,
  onNew,
}: {
  roomName: string;
  onNew?: () => void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconCircleDot />
        </EmptyMedia>
        <EmptyTitle>No issues yet</EmptyTitle>
        <EmptyDescription>
          Create the first issue for #{roomName}.
        </EmptyDescription>
      </EmptyHeader>
      {onNew && (
        <EmptyContent>
          <Button onClick={onNew}>
            <IconPlus data-icon="inline-start" />
            New issue
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

/** The filters match no issue. The channel may still have others. */
export function IssuesTabFilteredEmpty({ onClear }: { onClear: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconFilterOff />
        </EmptyMedia>
        <EmptyTitle>No matching issues</EmptyTitle>
        <EmptyDescription>
          No issue in this channel matches these filters.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={onClear}>
          Show all issues
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** A stale `?tab=issues` link to a channel that never turned Issues on. */
export function IssuesTabOff() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconToggleLeft />
        </EmptyMedia>
        <EmptyTitle>Issues are off in this channel</EmptyTitle>
        <EmptyDescription>
          A channel manager can turn them on from the tab menu.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
