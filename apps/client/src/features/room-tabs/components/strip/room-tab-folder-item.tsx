'use client';

import type { RoomBookmark, RoomFolder } from '@conduit/contract';
import { Button, buttonVariants } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { Twemoji } from '@conduit/ui/components/twemoji';
import {
  IconDots,
  IconExternalLink,
  IconFile,
  IconFolderSymlink,
  IconLayoutBoard,
  IconPencil,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';

import { RoomLibraryRowBody } from '@/features/room-library/components/room-library-row-body';
import { fileUrlsQuery } from '@/services/files/queries';
import {
  useMoveRoomBookmark,
  useRemoveRoomBookmark,
} from '@/services/room-tabs/hooks';

import {
  folderItemMoveTargets,
  folderItemSubtitle,
} from '../../lib/room-tab-folder';
import { RoomTabLinkIcon } from './room-tab-link';

const rowClass = buttonVariants({
  variant: 'ghost',
  className:
    'h-auto min-w-0 flex-1 justify-start gap-3 px-2 py-1.5 text-left font-normal',
});

function RoomTabFolderItemIcon({ bookmark }: { bookmark: RoomBookmark }) {
  if (bookmark.kind === 'link') return <RoomTabLinkIcon bookmark={bookmark} />;
  if (bookmark.emoji) {
    return <Twemoji className="size-4 shrink-0">{bookmark.emoji}</Twemoji>;
  }
  return bookmark.kind === 'canvas' ? <IconLayoutBoard /> : <IconFile />;
}

/** Where the item opens: a link's address, a file's signed address once it loads, or null for a canvas. */
function useFolderItemHref(bookmark: RoomBookmark) {
  const { data: urls } = useQuery({
    ...fileUrlsQuery(bookmark.fileId ? [bookmark.fileId] : []),
    enabled: !!bookmark.fileId,
  });
  if (bookmark.kind === 'link') return bookmark.url;
  if (!bookmark.fileId) return null;
  const url = urls?.get(bookmark.fileId);
  return url ? (url.viewUrl ?? url.downloadUrl) : null;
}

/**
 * One item in a folder's popover: its icon, title and second line, which opens it, and a `⋯` menu. Rename, move
 * and remove show only to a viewer who may edit folders.
 */
export function RoomTabFolderItem({
  roomId,
  bookmark,
  folders,
  bookmarks,
  canEditFolders,
  canEditTabs,
  onOpenCanvas,
  onRename,
}: {
  roomId: string;
  bookmark: RoomBookmark;
  /** Every folder and bookmark in the room, for the Move to menu. */
  folders: RoomFolder[];
  bookmarks: RoomBookmark[];
  canEditFolders: boolean;
  canEditTabs: boolean;
  onOpenCanvas: (canvasId: string) => void;
  onRename: (bookmark: RoomBookmark) => void;
}) {
  const href = useFolderItemHref(bookmark);
  const move = useMoveRoomBookmark();
  const remove = useRemoveRoomBookmark(roomId);
  const targets = folderItemMoveTargets(bookmark, folders, canEditTabs);
  const onError = (error: Error) => toast.error(error.message);
  const body = (
    <RoomLibraryRowBody
      icon={<RoomTabFolderItemIcon bookmark={bookmark} />}
      title={bookmark.title}
      subtitle={folderItemSubtitle(bookmark)}
    />
  );
  const { canvasId } = bookmark;
  const openLink = {
    href: href ?? undefined,
    target: '_blank',
    rel: 'noopener noreferrer',
  };

  return (
    <div className="group/folder-item flex min-w-0 items-center gap-1">
      {canvasId ? (
        <Button
          variant="ghost"
          className={rowClass}
          onClick={() => onOpenCanvas(canvasId)}
        >
          {body}
        </Button>
      ) : (
        <a {...openLink} aria-disabled={!href} className={rowClass}>
          {body}
        </a>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`More actions for ${bookmark.title}`}
              className="text-muted-foreground hover:text-foreground"
            />
          }
        >
          <IconDots />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {canvasId ? (
            <DropdownMenuItem onClick={() => onOpenCanvas(canvasId)}>
              <IconExternalLink data-slot="icon" />
              Open
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem disabled={!href} render={<a {...openLink} />}>
              <IconExternalLink data-slot="icon" />
              Open
            </DropdownMenuItem>
          )}
          {canEditFolders && (
            <>
              <DropdownMenuItem onClick={() => onRename(bookmark)}>
                <IconPencil data-slot="icon" />
                Rename
              </DropdownMenuItem>
              {targets.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <IconFolderSymlink data-slot="icon" />
                    Move to
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-44">
                    {targets.map((target) => (
                      <DropdownMenuItem
                        key={target.folderId ?? 'tab'}
                        onClick={() =>
                          move.mutate(
                            {
                              bookmarkId: bookmark.id,
                              folderId: target.folderId,
                              // The end of the folder, or of the room's own links.
                              position: bookmarks.filter(
                                (one) => one.folderId === target.folderId
                              ).length,
                            },
                            { onError }
                          )
                        }
                      >
                        <span className="truncate">{target.label}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  remove.mutate({ bookmarkId: bookmark.id }, { onError })
                }
              >
                <IconTrash data-slot="icon" />
                Remove
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
