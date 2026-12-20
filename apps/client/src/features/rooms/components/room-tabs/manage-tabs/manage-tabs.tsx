'use client';

import { canChannel, roomTabLayoutOf } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { roomCanvasesQuery } from '@/services/canvases/queries';
import { useSetRoomTabLayout } from '@/services/room-tabs/hooks';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { type RoomTabRow, roomTabRows } from '../../../lib/room-tab-rows';
import { ManageTabsDelete } from './manage-tabs-delete';
import { type ManageTabsEdit, ManageTabsList } from './manage-tabs-list';
import { ManageTabsNew } from './manage-tabs-new';

function ManageTabsSkeleton() {
  return (
    <div className="flex flex-col gap-px overflow-hidden rounded-lg border">
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-11 rounded-none" />
      ))}
    </div>
  );
}

function ManageTabsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <Empty className="py-6">
      <EmptyHeader>
        <EmptyTitle>Couldn’t load the tabs</EmptyTitle>
        <EmptyDescription>
          Check your connection and try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/**
 * The Tabs page of a channel's or DM's details: every tab in its order, which the viewer reorders, hides, deletes
 * and adds to when the room lets them edit tabs. Everyone else sees the list without controls.
 */
export function ManageTabs({ roomId }: { roomId: string }) {
  const workspaceRole = useWorkspaceRole();
  const { data: room } = useQuery(roomQuery(roomId));
  const tabs = useQuery(roomTabsQuery(roomId));
  const canvases = useQuery(roomCanvasesQuery(roomId));
  const setLayout = useSetRoomTabLayout();
  const [deleting, setDeleting] = useState<RoomTabRow | null>(null);
  const rows =
    tabs.data && canvases.data
      ? roomTabRows(tabs.data, canvases.data, room?.kind)
      : null;
  const failed = tabs.isError || canvases.isError;
  const canEdit = !!room && canChannel('editTabs', workspaceRole, room);
  const place = room?.kind === 'dm' ? 'conversation' : 'channel';

  const save = (next: RoomTabRow[]) =>
    setLayout.mutate({ roomId, ...roomTabLayoutOf(next) });
  const edit: ManageTabsEdit | null =
    canEdit && rows
      ? {
          reorder: save,
          toggleHidden: (row) =>
            save(
              rows.map((each) =>
                each.key === row.key ? { ...each, hidden: !each.hidden } : each
              )
            ),
          remove: setDeleting,
        }
      : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Manage tabs</h3>
          <p className="text-muted-foreground text-sm">
            {canEdit
              ? `Reorder, add, remove, and hide the tabs that everyone sees in this ${place}.`
              : `The tabs that everyone sees in this ${place}.`}
          </p>
        </div>
        {canEdit && room && rows && (
          <ManageTabsNew room={room} tabCount={rows.length} />
        )}
      </div>
      {rows && <ManageTabsList rows={rows} edit={edit} />}
      {!rows && failed && (
        <ManageTabsFailed
          onRetry={() => {
            void tabs.refetch();
            void canvases.refetch();
          }}
        />
      )}
      {!rows && !failed && <ManageTabsSkeleton />}
      <ManageTabsDelete
        roomId={roomId}
        row={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </div>
  );
}
