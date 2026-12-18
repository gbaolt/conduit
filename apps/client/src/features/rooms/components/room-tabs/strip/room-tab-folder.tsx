'use client';

import {
  canChannel,
  type RoomBookmark,
  type RoomFolder,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@conduit/ui/components/popover';
import { cn } from '@conduit/ui/lib/utils';
import { IconChevronDown, IconFolder, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ComponentProps, useState } from 'react';

import { fileUrlsQuery } from '@/services/files/queries';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { folderItems } from '../../../lib/room-tab-folder';
import { RoomLinkDialog } from '../room-link-dialog';
import { RoomTabBookmarkDialog } from './room-tab-bookmark-dialog';
import { RoomTabFolderItem } from './room-tab-folder-item';
import { roomTabButtonClass } from './room-tab-link';

/**
 * A folder pinned as a tab. It opens a popover listing what is filed in it, each with a `⋯` menu, and an Add
 * link row for a viewer who may edit folders. The trigger takes the props of the button it renders, so a
 * `RoomTabStripItem` can make it draggable.
 */
export function RoomTabFolder({
  roomId,
  folder,
  onOpenCanvas,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  roomId: string;
  folder: RoomFolder;
  onOpenCanvas: (canvasId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<RoomBookmark | null>(null);
  const workspaceRole = useWorkspaceRole();
  const { data: room } = useQuery(roomQuery(roomId));
  const { data: state } = useQuery(roomTabsQuery(roomId));
  const folders = state?.folders ?? [];
  const bookmarks = state?.bookmarks ?? [];
  const items = folderItems(bookmarks, folder.id);
  const fileIds = items.flatMap((item) => (item.fileId ? [item.fileId] : []));
  // One request for every file in the folder, sent once the popover opens.
  const { data: fileUrls } = useQuery({
    ...fileUrlsQuery(fileIds),
    enabled: open && fileIds.length > 0,
  });
  const hrefOf = (item: RoomBookmark) => {
    if (item.kind === 'link') return item.url;
    const url = item.fileId ? fileUrls?.get(item.fileId) : undefined;
    return url ? (url.viewUrl ?? url.downloadUrl) : null;
  };
  const canEditFolders =
    !!room && canChannel('editFolders', workspaceRole, room);
  const canEditTabs = !!room && canChannel('editTabs', workspaceRole, room);

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              className={cn(roomTabButtonClass, className)}
              {...props}
            />
          }
        >
          <IconFolder />
          <span className="truncate">{folder.name}</span>
          <IconChevronDown className="text-muted-foreground size-3.5!" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 gap-1">
          <PopoverHeader className="px-2 pt-1">
            <PopoverTitle className="truncate">{folder.name}</PopoverTitle>
          </PopoverHeader>
          {items.length === 0 ? (
            <Empty className="gap-1 p-4">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconFolder />
                </EmptyMedia>
                <EmptyTitle>Nothing here yet</EmptyTitle>
                <EmptyDescription>
                  Links, canvases and files filed in this folder show up here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="-mx-1 flex max-h-80 flex-col overflow-y-auto px-1">
              {items.map((bookmark) => (
                <li key={bookmark.id}>
                  <RoomTabFolderItem
                    roomId={roomId}
                    bookmark={bookmark}
                    href={hrefOf(bookmark)}
                    folders={folders}
                    bookmarks={bookmarks}
                    canEditFolders={canEditFolders}
                    canEditTabs={canEditTabs}
                    onOpenCanvas={(canvasId) => {
                      setOpen(false);
                      onOpenCanvas(canvasId);
                    }}
                    onRename={(item) => {
                      setOpen(false);
                      setRenaming(item);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {canEditFolders && (
            <Button
              variant="ghost"
              className="text-muted-foreground justify-start px-2"
              onClick={() => {
                setOpen(false);
                setAdding(true);
              }}
            >
              <IconPlus data-icon="inline-start" />
              Add link
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {/* Outside the popover, so a dialog it opens stays open after the popover closes. */}
      <RoomLinkDialog
        roomId={roomId}
        folderId={folder.id}
        open={adding}
        onOpenChange={setAdding}
      />
      <RoomTabBookmarkDialog
        bookmark={renaming}
        onClose={() => setRenaming(null)}
      />
    </>
  );
}
