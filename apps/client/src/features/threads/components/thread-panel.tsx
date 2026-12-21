'use client';

import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  IconArrowLeft,
  IconDots,
  IconMessageDots,
  IconX,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, Suspense } from 'react';

import { Conversation } from '@/features/messages/components/conversation/conversation';
import { ConversationLoading } from '@/features/messages/components/conversation/conversation-loading';
import { SummaryThreadItem } from '@/features/messages/components/summary/summary-menu';
import { SummaryProvider } from '@/features/messages/context/summary';
import { useRoomName } from '@/features/messages/hooks/use-room-name';
import { threadRootQuery } from '@/services/messages/queries';
import { useAiSettings } from '@/services/workspaces/hooks';

function ThreadRoomName({ roomId }: { roomId: string }) {
  const { title } = useRoomName(roomId);

  return (
    <span className="text-muted-foreground min-w-0 flex-1 truncate text-sm">
      {title}
    </span>
  );
}

/**
 * The header's Thread actions menu. Every action in it is AI, so it shows only once the workspace's setting has
 * loaded and says AI is on, and the thread never has an empty menu.
 */
function ThreadPanelMenu({ children }: { children?: ReactNode }) {
  const { data } = useAiSettings();
  if (data?.aiEnabled !== true) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Thread actions"
            className="pointer-coarse:size-11"
          />
        }
      >
        <IconDots />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <SummaryThreadItem />
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"]:not([hidden]):not([data-closed]), [role="alertdialog"]:not([hidden]):not([data-closed]), [role="menu"]:not([hidden]):not([data-closed])';

/** One thread: its root, the replies, and a composer that replies in it. */
export function ThreadPanel({
  roomId,
  threadId,
  menu,
  onClose,
}: {
  /** The room the page shows. Without it the thread opens in the room its root belongs to. */
  roomId?: string;
  threadId: string;
  /** More AI items for the header menu, after Summarize this thread. */
  menu?: ReactNode;
  onClose: () => void;
}) {
  const root = useQuery(threadRootQuery(threadId));
  const room = roomId ?? root.data?.roomId;
  // A link can name a message that is gone, in another channel, or itself a reply.
  const missing =
    root.isError ||
    (root.data && (root.data.roomId !== room || root.data.parentId));

  return (
    <SummaryProvider target={{ kind: 'thread', messageId: threadId }}>
      <section
        aria-label="Thread"
        className="flex h-full min-h-0 flex-col"
        onKeyDown={(event) => {
          if (
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !document.querySelector(OPEN_OVERLAY_SELECTOR)
          ) {
            onClose();
          }
        }}
      >
        <header className="flex min-h-12 shrink-0 items-center gap-2 border-b px-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to conversation"
            className="-ms-2 xl:hidden pointer-coarse:size-11"
            onClick={onClose}
          >
            <IconArrowLeft />
          </Button>
          <h2 className="ml-2 flex items-center gap-2 font-semibold">
            <IconMessageDots className="size-4" /> Thread
          </h2>
          {room ? (
            <ThreadRoomName roomId={room} />
          ) : (
            <span className="flex-1" />
          )}
          <ThreadPanelMenu>{menu}</ThreadPanelMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close thread"
            className="max-xl:hidden pointer-coarse:size-11"
            onClick={onClose}
          >
            <IconX />
          </Button>
        </header>
        {missing ? (
          <p className="text-muted-foreground p-4 text-sm">
            This thread isn&apos;t available.
          </p>
        ) : (
          room && (
            // The Threads page has not loaded this room, and suspending past the panel loops the layout's boundary.
            <Suspense fallback={<ConversationLoading />}>
              <Conversation roomId={room} parentId={threadId} start={null} />
            </Suspense>
          )
        )}
      </section>
    </SummaryProvider>
  );
}
