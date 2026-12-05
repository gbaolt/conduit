'use client';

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
  IconAlertTriangle,
  IconFilterOff,
  IconLayoutBoard,
  type TablerIcon,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useQueryStates } from 'nuqs';
import { useMemo, useState } from 'react';

import { canvasesQuery } from '@/services/canvases/queries';

import { canvasListParams } from './canvas-list-params';
import { CanvasListSkeleton } from './canvas-list-skeleton';
import {
  type CanvasListDialog,
  CanvasListTable,
  type OpenDialog,
} from './canvas-list-table';

const CanvasShareDialog = dynamic(
  () =>
    import('../canvas-share-dialog').then((module) => module.CanvasShareDialog),
  { ssr: false }
);
const CanvasActionMenuDelete = dynamic(
  () =>
    import('../canvas-action-menu').then(
      (module) => module.CanvasActionMenuDelete
    ),
  { ssr: false }
);

function CanvasListState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: TablerIcon;
  title: string;
  description: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && (
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={action.onClick}>
            {action.label}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

function CanvasListContent({ onOpenDialog }: { onOpenDialog: OpenDialog }) {
  const [{ scope, q }, setParams] = useQueryStates(canvasListParams);
  const canvases = useQuery(canvasesQuery(scope));
  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      canvases.data?.filter((canvas) =>
        canvas.title.toLowerCase().includes(needle)
      ) ?? [],
    [canvases.data, needle]
  );

  if (canvases.isPending) return <CanvasListSkeleton />;
  if (canvases.isError) {
    return (
      <CanvasListState
        icon={IconAlertTriangle}
        title="Couldn't load canvases"
        description="Check your connection, then try again."
        action={{ label: 'Retry', onClick: () => void canvases.refetch() }}
      />
    );
  }

  if (shown.length === 0) {
    return scope !== 'all' || needle ? (
      <CanvasListState
        icon={IconFilterOff}
        title="No matching canvases"
        description="No canvas you can open matches this search."
        action={{
          label: 'Clear filters',
          onClick: () => void setParams({ scope: null, q: null }),
        }}
      />
    ) : (
      <CanvasListState
        icon={IconLayoutBoard}
        title="No canvases yet"
        description="Canvases in your channels and ones shared with you show up here."
      />
    );
  }

  return <CanvasListTable canvases={shown} onOpenDialog={onOpenDialog} />;
}

function CanvasListDialogs({
  dialog,
  onDialogChange,
}: {
  dialog: CanvasListDialog;
  onDialogChange: OpenDialog;
}) {
  // The closed dialog stays mounted until the next one opens, so it can animate out.
  const [shown, setShown] = useState(dialog);
  if (dialog && dialog !== shown) setShown(dialog);
  if (!shown) return null;

  const onOpenChange = (open: boolean) => {
    if (!open) onDialogChange(null);
  };
  return shown.kind === 'share' ? (
    <CanvasShareDialog
      canvas={shown.canvas}
      open={dialog === shown}
      onOpenChange={onOpenChange}
    />
  ) : (
    <CanvasActionMenuDelete
      canvas={shown.canvas}
      open={dialog === shown}
      onOpenChange={onOpenChange}
    />
  );
}

export function CanvasList() {
  const [dialog, setDialog] = useState<CanvasListDialog>(null);

  return (
    <>
      <CanvasListContent onOpenDialog={setDialog} />
      <CanvasListDialogs dialog={dialog} onDialogChange={setDialog} />
    </>
  );
}
