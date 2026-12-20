import { Button } from '@conduit/ui/components/button';
import { IconLock, IconPlus } from '@tabler/icons-react';

/** The bar under the room tabs. It renders before the issues load. */
export function IssuesTabToolbar({
  canCreate,
  onNew,
}: {
  canCreate: boolean;
  onNew: () => void;
}) {
  return (
    <div className="flex h-14 shrink-0 items-center justify-end border-b px-6">
      {canCreate && (
        <Button onClick={onNew}>
          <IconPlus data-icon="inline-start" />
          New issue
        </Button>
      )}
    </div>
  );
}

export function IssuesTabArchivedBanner() {
  return (
    <p className="bg-muted/50 text-muted-foreground flex shrink-0 items-center gap-2 border-b px-6 py-2 text-sm">
      <IconLock aria-hidden className="size-4" />
      This channel is archived. Issues are read only.
    </p>
  );
}
