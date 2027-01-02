'use client';

import { canChannel, canCreateCanvas, MAX_ROOM_TABS } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { toast } from '@conduit/ui/components/toast';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import {
  IconAdjustmentsHorizontal,
  IconCircleDot,
  IconFolderPlus,
  IconLayoutBoard,
  IconLink,
  IconPlus,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { EnableIssuesDialog } from '@/features/issues/components/dialogs/enable-issues-dialog';
import { useCreateCanvas } from '@/services/canvases/hooks';
import { roomCanvasesQuery } from '@/services/canvases/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { roomTabRows } from '../../../lib/room-tab-rows';
import { RoomFolderDialog } from '../room-folder-dialog';
import { RoomLinkDialog } from '../room-link-dialog';

/**
 * The `+` after the tabs, styled like the composer's attach button. It adds a link, a folder or a canvas, and
 * `customize` opens the room's Tabs page. A link goes into a folder for a viewer who may not edit tabs, so Link
 * shows to them once the room has a folder. Folder and `customize` show only to viewers who may edit tabs.
 */
export function RoomTabAddMenu({
  roomId,
  onOpenTab,
  customize,
}: {
  roomId: string;
  /** Opens a tab by its `?tab=` value, such as a new canvas or Issues once it is on. */
  onOpenTab: (tab: string) => void;
  /** A `RoomTabAddMenuCustomize` that opens the room's Tabs page, which only a channel or a DM knows how to open. */
  customize?: ReactNode;
}) {
  const [dialog, setDialog] = useState<'link' | 'folder' | 'issues' | null>(
    null
  );
  const { data: room } = useQuery(roomQuery(roomId));
  const { data: state } = useQuery(roomTabsQuery(roomId));
  const { data: canvases } = useQuery(roomCanvasesQuery(roomId));
  const hasFolders = (state?.folders.length ?? 0) > 0;
  // A folder is a tab of its own, so it cannot be added once the room has as many tabs as it may.
  const atTabLimit =
    !!state &&
    !!canvases &&
    roomTabRows(state, canvases, room?.kind).length >= MAX_ROOM_TABS;
  const workspaceRole = useWorkspaceRole();
  const create = useCreateCanvas();

  if (!room) return null;
  const canEditTabs = canChannel('editTabs', workspaceRole, room);
  const canAddLink =
    canEditTabs ||
    (hasFolders && canChannel('editFolders', workspaceRole, room));
  const canAddCanvas = canCreateCanvas(workspaceRole, room);
  // Issues turn on once per channel, and the prefix is permanent.
  const canEnableIssues =
    canEditTabs && room.kind === 'channel' && !!state && !state.issuePrefix;
  if (!canAddLink && !canAddCanvas) return null;
  const label = room.kind === 'dm' ? 'Add to conversation' : 'Add to channel';
  const closeDialog = (open: boolean) => !open && setDialog(null);

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                // Stays focusable with aria-disabled, so its tooltip still shows while a canvas is created.
                disabled={create.isPending}
                focusableWhenDisabled
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={label}
                    className="group text-muted-foreground hover:text-foreground shrink-0 rounded-full"
                  />
                }
              />
            }
          >
            <IconPlus className="size-4 transition-[rotate] duration-200 ease-out group-aria-expanded:rotate-135" />
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-48">
          {canAddLink && (
            <DropdownMenuItem onClick={() => setDialog('link')}>
              <IconLink data-slot="icon" />
              Link
            </DropdownMenuItem>
          )}
          {canEditTabs && (
            <DropdownMenuItem
              disabled={atTabLimit}
              onClick={() => setDialog('folder')}
            >
              <IconFolderPlus data-slot="icon" />
              Folder
              {atTabLimit && (
                <span className="text-muted-foreground ml-auto text-xs">
                  {MAX_ROOM_TABS} tab limit
                </span>
              )}
            </DropdownMenuItem>
          )}
          {canAddCanvas && (
            <DropdownMenuItem
              onClick={() =>
                create.mutate(
                  { roomId },
                  {
                    onSuccess: (canvas) => onOpenTab(canvas.id),
                    onError: (error) => toast.error(error.message),
                  }
                )
              }
            >
              <IconLayoutBoard data-slot="icon" />
              Canvas
            </DropdownMenuItem>
          )}
          {canEnableIssues && (
            <DropdownMenuItem
              disabled={atTabLimit}
              onClick={() => setDialog('issues')}
            >
              <IconCircleDot data-slot="icon" />
              Issues
            </DropdownMenuItem>
          )}
          {canEditTabs && customize && (
            <>
              <DropdownMenuSeparator />
              {customize}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <RoomLinkDialog
        roomId={roomId}
        open={dialog === 'link'}
        onOpenChange={closeDialog}
      />
      <RoomFolderDialog
        roomId={roomId}
        open={dialog === 'folder'}
        onOpenChange={closeDialog}
      />
      {room.kind === 'channel' && (
        <EnableIssuesDialog
          room={room}
          open={dialog === 'issues'}
          onOpenChange={closeDialog}
          onEnabled={() => onOpenTab('issues')}
        />
      )}
    </>
  );
}

/** The `+` menu's Customize tabs row. The channel or DM that renders it opens its details on the Tabs page. */
export function RoomTabAddMenuCustomize({ onClick }: { onClick: () => void }) {
  return (
    <DropdownMenuItem onClick={onClick}>
      <IconAdjustmentsHorizontal data-slot="icon" />
      Customize tabs
    </DropdownMenuItem>
  );
}
