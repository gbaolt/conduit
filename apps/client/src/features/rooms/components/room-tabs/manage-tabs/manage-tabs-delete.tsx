'use client';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { toast } from '@conduit/ui/components/toast';
import { useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { useDeleteCanvas } from '@/services/canvases/hooks';
import {
  useDeleteRoomFolder,
  useRemoveRoomBookmark,
} from '@/services/room-tabs/hooks';

import { type RoomTabRow, roomTabTitle } from '../../../lib/room-tab-rows';

type DeletableRow = Extract<RoomTabRow, { kind: 'canvas' | 'folder' | 'link' }>;

const CONSEQUENCE: Record<DeletableRow['kind'], string> = {
  canvas: 'Nobody will be able to open the canvas again.',
  folder: 'The links and bookmarks inside it go with it.',
  link: 'The tab goes away. The page it points to is not touched.',
};

function useDeleteRow(roomId: string) {
  const deleteCanvas = useDeleteCanvas();
  const deleteFolder = useDeleteRoomFolder(roomId);
  const removeLink = useRemoveRoomBookmark(roomId);

  return {
    isPending:
      deleteCanvas.isPending || deleteFolder.isPending || removeLink.isPending,
    run: (row: DeletableRow) => {
      switch (row.kind) {
        case 'canvas':
          return deleteCanvas.mutateAsync({ canvasId: row.canvas.id });
        case 'folder':
          return deleteFolder.mutateAsync({ folderId: row.folder.id });
        case 'link':
          return removeLink.mutateAsync({ bookmarkId: row.bookmark.id });
      }
    },
  };
}

/** Asks before a tab is deleted, saying what goes with it. `row` is null while nothing is being deleted. */
export function ManageTabsDelete({
  roomId,
  row,
  onOpenChange,
}: {
  roomId: string;
  row: RoomTabRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useDeleteRow(roomId);
  // The last row stays on screen while the dialog animates closed.
  const [shown, setShown] = useState<DeletableRow | null>(null);
  const target =
    row &&
    (row.kind === 'canvas' || row.kind === 'folder' || row.kind === 'link')
      ? row
      : null;
  if (target && target !== shown) setShown(target);

  return (
    <AlertDialog open={!!target} onOpenChange={onOpenChange}>
      {shown && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{roomTabTitle(shown)}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {CONSEQUENCE[shown.kind]}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <StatusButton
              variant="destructive"
              status={remove.isPending ? 'loading' : 'idle'}
              onClick={() =>
                void remove.run(shown).then(
                  () => onOpenChange(false),
                  (error: Error) => toast.error(error.message)
                )
              }
            >
              Delete
            </StatusButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
