'use client';

import { canCreateCanvas, MAX_ROOM_TABS, type Room } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { toast } from '@conduit/ui/components/toast';
import {
  IconFolder,
  IconLayoutBoard,
  IconLink,
  IconPlus,
} from '@tabler/icons-react';
import { useState } from 'react';

import { useCreateCanvas } from '@/services/canvases/hooks';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { RoomFolderDialog } from '../room-folder-dialog';
import { RoomLinkDialog } from '../room-link-dialog';

/**
 * The "New tab" menu: a link, a folder, or a canvas. Link and Folder open their dialogs over the details dialog.
 * Canvas adds a canvas to the room, as the tab strip's `+` does. The menu is off once the room has every tab it
 * can hold.
 */
export function ManageTabsNew({
  room,
  tabCount,
}: {
  room: Room;
  tabCount: number;
}) {
  const workspaceRole = useWorkspaceRole();
  const createCanvas = useCreateCanvas();
  const [dialog, setDialog] = useState<'link' | 'folder' | null>(null);
  const full = tabCount >= MAX_ROOM_TABS;
  const onOpenChange = (open: boolean) => !open && setDialog(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="xs"
              disabled={full || createCanvas.isPending}
              title={
                full ? `A room can have ${MAX_ROOM_TABS} tabs.` : undefined
              }
            />
          }
        >
          <IconPlus data-icon="inline-start" />
          New tab
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onClick={() => setDialog('link')}>
            <IconLink />
            Link
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDialog('folder')}>
            <IconFolder />
            Folder
          </DropdownMenuItem>
          {canCreateCanvas(workspaceRole, room) && (
            <DropdownMenuItem
              onClick={() =>
                createCanvas.mutate(
                  { roomId: room.id },
                  {
                    onSuccess: () => toast.success('Canvas added'),
                    onError: (error) => toast.error(error.message),
                  }
                )
              }
            >
              <IconLayoutBoard />
              Canvas
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <RoomLinkDialog
        roomId={room.id}
        open={dialog === 'link'}
        onOpenChange={onOpenChange}
      />
      <RoomFolderDialog
        roomId={room.id}
        open={dialog === 'folder'}
        onOpenChange={onOpenChange}
      />
    </>
  );
}
