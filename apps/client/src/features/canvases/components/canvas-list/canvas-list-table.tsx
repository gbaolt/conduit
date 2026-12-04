'use client';

import type { Canvas } from '@conduit/contract';
import { buttonVariants } from '@conduit/ui/components/button';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@conduit/ui/components/dropdown-menu';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { cn } from '@conduit/ui/lib/utils';
import {
  IconHash,
  IconLayoutBoard,
  IconLink,
  IconMessage,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { type ColumnDef, useTable } from '@tanstack/react-table';
import Link from 'next/link';
import { useEffect, useMemo, useRef } from 'react';

import { DataTable } from '@/components/data-table/data-table';
import { getDataTableActionsColumn } from '@/components/data-table/data-table-actions-column';
import { copyText } from '@/features/rooms/lib/copy-text';
import {
  type DataTableFeatures,
  dataTableFeatures,
} from '@/lib/data-table-features';
import { canvasQuery } from '@/services/canvases/queries';

import { CANVAS_COVERS } from '../../lib/canvas-covers';
import { canvasHref } from '../../lib/canvas-href';

const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const fullFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'full',
  timeStyle: 'short',
});

export type CanvasListDialog = {
  kind: 'share' | 'delete';
  canvas: Canvas;
} | null;
export type OpenDialog = (dialog: CanvasListDialog) => void;

function CanvasListPlace({ canvas }: { canvas: Canvas }) {
  if (canvas.roomKind === 'dm') {
    return (
      <>
        <IconMessage className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">Direct message</span>
      </>
    );
  }
  return canvas.roomId ? (
    <>
      <IconHash className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{canvas.roomName}</span>
    </>
  ) : (
    <>
      <IconUsers className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">Shared</span>
    </>
  );
}

const PREFETCH_DWELL_MS = 120;

function CanvasListTitle({ canvas }: { canvas: Canvas }) {
  const queryClient = useQueryClient();
  const prefetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelPrefetch = () => {
    clearTimeout(prefetchTimer.current);
  };
  const prefetch = () => {
    void import('../canvas-editor/canvas-editor').catch(() => {});
    clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => {
      void queryClient.prefetchQuery(canvasQuery(canvas.id));
    }, PREFETCH_DWELL_MS);
  };

  useEffect(() => cancelPrefetch, []);

  return (
    <>
      <Link
        href={canvasHref(canvas)}
        onPointerEnter={prefetch}
        onPointerLeave={cancelPrefetch}
        onFocus={prefetch}
        onBlur={cancelPrefetch}
        className={cn(
          buttonVariants({
            variant: 'ghost',
            size: 'sm',
          }),
          '-mx-1.5 h-auto max-w-full justify-start px-1.5 py-1 font-medium has-data-[icon=inline-start]:ps-1.5'
        )}
      >
        {canvas.coverPreset && (
          <span
            aria-hidden
            data-slot="canvas-cover-thumbnail"
            data-cover={canvas.coverPreset}
            className={cn(
              'ring-foreground/10 h-4 w-7 shrink-0 rounded-xs ring-1 ring-inset',
              CANVAS_COVERS[canvas.coverPreset].className
            )}
          />
        )}
        {canvas.icon ? (
          <Twemoji className="size-4 shrink-0">{canvas.icon}</Twemoji>
        ) : (
          <IconLayoutBoard data-icon="inline-start" />
        )}
        <span className="truncate">{canvas.title}</span>
      </Link>
      <p className="text-muted-foreground flex items-center gap-1 truncate text-xs sm:hidden">
        <CanvasListPlace canvas={canvas} />
      </p>
    </>
  );
}

function CanvasListActions({
  canvas,
  onOpenDialog,
}: {
  canvas: Canvas;
  onOpenDialog: OpenDialog;
}) {
  return (
    <>
      <DropdownMenuItem
        onClick={() =>
          copyText(new URL(canvasHref(canvas), location.origin).toString())
        }
      >
        <IconLink data-slot="icon" />
        Copy link
      </DropdownMenuItem>
      {canvas.roomId === null && canvas.access.manageSharing && (
        <DropdownMenuItem
          onClick={() => onOpenDialog({ kind: 'share', canvas })}
        >
          <IconUsers data-slot="icon" />
          Share
        </DropdownMenuItem>
      )}
      {canvas.access.delete && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => onOpenDialog({ kind: 'delete', canvas })}
          >
            <IconTrash data-slot="icon" />
            Delete canvas
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

export function getCanvasListColumns(
  onOpenDialog: OpenDialog
): ColumnDef<DataTableFeatures, Canvas>[] {
  return [
    {
      id: 'title',
      accessorKey: 'title',
      header: 'Title',
      cell: ({ row }) => <CanvasListTitle canvas={row.original} />,
      meta: { className: 'w-auto!' },
    },
    {
      id: 'place',
      header: 'In',
      size: 192,
      cell: ({ row }) => (
        <span className="flex items-center gap-1">
          <CanvasListPlace canvas={row.original} />
        </span>
      ),
      meta: { className: 'text-muted-foreground hidden sm:table-cell' },
    },
    {
      id: 'updatedBy',
      header: 'Last edited by',
      size: 192,
      cell: ({ row }) => (
        <span className="block truncate">
          {row.original.updatedByName ?? '—'}
        </span>
      ),
      meta: { className: 'text-muted-foreground hidden md:table-cell' },
    },
    {
      id: 'updatedAt',
      header: 'Updated',
      size: 96,
      cell: ({ row }) => (
        <time
          dateTime={row.original.updatedAt.toISOString()}
          title={fullFormat.format(row.original.updatedAt)}
        >
          {dayFormat.format(row.original.updatedAt)}
        </time>
      ),
      meta: { className: 'text-muted-foreground text-right tabular-nums' },
    },
    getDataTableActionsColumn<Canvas>({
      actions: ({ row }) => (
        <CanvasListActions canvas={row.original} onOpenDialog={onOpenDialog} />
      ),
      getAriaLabel: (row) => `Actions for “${row.original.title}”`,
      contentClassName: 'w-44 bg-popover',
    }),
  ];
}

export const CANVAS_TABLE_CLASS = 'px-4 [&_[data-slot=table]]:min-w-0!';

export function CanvasListTable({
  canvases,
  onOpenDialog,
}: {
  canvases: Canvas[];
  onOpenDialog: OpenDialog;
}) {
  const columns = useMemo(
    () => getCanvasListColumns(onOpenDialog),
    [onOpenDialog]
  );
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: canvases,
    getRowId: (canvas) => canvas.id,
    meta: { pagination: false },
    manualPagination: true,
    pageCount: 1,
    enableSorting: false,
    enableRowSelection: false,
    enableHiding: false,
    enableFilters: false,
  });

  return (
    <DataTable
      table={table}
      aria-label="Canvases"
      className={CANVAS_TABLE_CLASS}
    />
  );
}
