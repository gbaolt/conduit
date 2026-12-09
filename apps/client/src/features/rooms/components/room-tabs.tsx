'use client';

import { canChannel, type Canvas } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@conduit/ui/components/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import { Twemoji } from '@conduit/ui/components/twemoji';
import {
  IconChevronLeft,
  IconChevronRight,
  IconLayoutBoard,
  IconMessageCircle,
  IconPaperclip,
  IconPlus,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useQueryState } from 'nuqs';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { CanvasViewSkeleton } from '@/features/canvases/components/canvas-view-skeleton';
import { RoomLibrary } from '@/features/room-library/components/room-library';
import { useCreateCanvas } from '@/services/canvases/hooks';
import { canvasQuery, roomCanvasesQuery } from '@/services/canvases/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import {
  prefetchTargetCanvasId,
  readTabStripOverflow,
  resolveRoomTab,
  type RoomCanvasIds,
  roomTabParam,
  tabStripScrollDelta,
  updateMountedCanvasTabs,
} from '../lib/room-tab';

const CanvasViewById = dynamic(
  () =>
    import('@/features/canvases/components/canvas-view').then(
      (m) => m.CanvasViewById
    ),
  { ssr: false, loading: () => <CanvasViewSkeleton /> }
);

function RoomTabCanvasIcon({ canvas }: { canvas: Canvas }) {
  return canvas.icon ? (
    <Twemoji className="size-4 shrink-0">{canvas.icon}</Twemoji>
  ) : (
    <IconLayoutBoard />
  );
}

/**
 * The `+` after the tabs, styled like the composer's attach button. It adds a canvas to the room and opens it.
 * Only people who can post see it.
 */
function RoomTabsAddMenu({
  roomId,
  onCreated,
}: {
  roomId: string;
  onCreated: (canvasId: string) => void;
}) {
  const { data: room } = useQuery(roomQuery(roomId));
  const workspaceRole = useWorkspaceRole();
  const create = useCreateCanvas();

  if (!room || !canChannel('post', workspaceRole, room)) return null;
  const label = room.kind === 'dm' ? 'Add to conversation' : 'Add to channel';

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={label}
                  disabled={create.isPending}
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
        <DropdownMenuItem
          onClick={() =>
            create.mutate(
              { roomId },
              {
                onSuccess: (canvas) => onCreated(canvas.id),
                onError: (error) => toast.error(error.message),
              }
            )
          }
        >
          <IconLayoutBoard data-slot="icon" />
          Canvas
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const PREFETCH_DWELL_MS = 120;

function warmCanvasChunks() {
  void import('@/features/canvases/components/canvas-view').catch(() => {});
  void import('@/features/canvases/components/canvas-editor/canvas-editor').catch(
    () => {}
  );
}

/**
 * Messages, then one tab per canvas, then `+`, directly under a channel's or DM's header. Messages stays mounted,
 * so switching back from a canvas does not reload the stream or lose scroll position.
 */
export function RoomTabs({
  roomId,
  banner,
  children,
}: {
  roomId: string;
  /** Optional banner rendered below the tabs bar, such as an archived channel notice. */
  banner?: ReactNode;
  /** The room's messages. */
  children: ReactNode;
}) {
  const [tab, setTab] = useQueryState('tab', roomTabParam);
  const queryClient = useQueryClient();
  const activeRoomRef = useRef<string | null>(roomId);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scrollViewport = useRef<HTMLDivElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const canvases = useQuery(roomCanvasesQuery(roomId));
  // A failed refresh keeps the tabs it already had.
  let ids: RoomCanvasIds = canvases.isError ? 'failed' : 'pending';
  if (canvases.data) ids = canvases.data.map((canvas) => canvas.id);
  const active = resolveRoomTab(tab, ids);
  const prefetchTarget = prefetchTargetCanvasId(tab, active);
  const validIds = Array.isArray(ids) ? ids : null;
  const [mountedState, setMountedState] = useState<{
    roomId: string;
    ids: string[];
  }>({ roomId, ids: [] });
  const mountedCanvases = updateMountedCanvasTabs(
    mountedState.roomId === roomId ? mountedState.ids : [],
    active,
    validIds
  );
  const selectTab = (next: string) => {
    setMountedState({
      roomId,
      ids: updateMountedCanvasTabs(mountedCanvases, next, validIds),
    });
    void setTab(next === 'messages' ? null : next);
  };
  const handleDeleted = (deletedId: string) => {
    if (
      activeRoomRef.current !== roomId ||
      window.location.pathname.split('/').at(-1) !== roomId
    ) {
      return;
    }
    const currentTab = new URLSearchParams(window.location.search).get('tab');
    if (currentTab !== deletedId && currentTab !== 'canvas') return;
    void setTab(null);
  };
  const cancelPrefetch = () => {
    clearTimeout(prefetchTimer.current);
  };
  const prefetchCanvas = (canvasId: string) => {
    warmCanvasChunks();
    clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => {
      void queryClient.prefetchQuery(canvasQuery(canvasId));
    }, PREFETCH_DWELL_MS);
  };
  const attachRoomRoot = (node: HTMLDivElement | null) => {
    if (!node) return;
    activeRoomRef.current = roomId;
    return () => {
      activeRoomRef.current = null;
      clearTimeout(prefetchTimer.current);
    };
  };
  const attachTabStrip = (strip: HTMLDivElement | null) => {
    if (!strip) return;
    const viewport = scrollViewport.current;
    const list = tabList.current;
    if (!viewport || !list) return;

    const bar = strip.parentElement;
    const sync = () => {
      const next = readTabStripOverflow({
        scrollLeft: viewport.scrollLeft,
        clientWidth: viewport.clientWidth,
        scrollWidth: viewport.scrollWidth,
      });
      strip.dataset.overflowStart = String(next.canScrollStart);
      strip.dataset.overflowEnd = String(next.canScrollEnd);
    };
    const handleWheel = (event: WheelEvent) => {
      if (
        event.deltaY === 0 ||
        event.deltaX !== 0 ||
        viewport.scrollWidth <= viewport.clientWidth
      ) {
        return;
      }
      event.preventDefault();
      viewport.scrollLeft += event.deltaY;
    };

    sync();

    const observer = new ResizeObserver((entries) => {
      if (bar && entries.some((entry) => entry.target === bar)) {
        list
          .querySelector('[data-active]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      sync();
    });

    if (bar) observer.observe(bar);
    observer.observe(viewport);
    observer.observe(list);
    viewport.addEventListener('scroll', sync, { passive: true });
    viewport.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', sync);
      viewport.removeEventListener('wheel', handleWheel);
    };
  };
  const scrollTabs = (direction: 'prev' | 'next') => {
    const viewport = scrollViewport.current;
    if (!viewport) return;
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    viewport.scrollBy({
      left: tabStripScrollDelta(viewport.clientWidth, direction),
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  useEffect(() => {
    if (!prefetchTarget) return;
    warmCanvasChunks();
    void queryClient.prefetchQuery(canvasQuery(prefetchTarget));
  }, [prefetchTarget, queryClient]);

  return (
    <Tabs
      ref={attachRoomRoot}
      value={active ?? tab}
      onValueChange={selectTab}
      className="min-h-0 flex-1 gap-0"
    >
      <div className="flex shrink-0 items-center gap-1 border-b px-4">
        <div
          ref={attachTabStrip}
          data-overflow-start="false"
          data-overflow-end="false"
          className="group/tab-strip relative flex min-w-0 items-center"
        >
          <div
            ref={scrollViewport}
            className="no-scrollbar min-w-0 scroll-px-8 overflow-x-auto overflow-y-hidden [mask-image:linear-gradient(to_right,transparent_var(--tab-fade-start-clear),black_var(--tab-fade-start),black_calc(100%-var(--tab-fade-end)),transparent_calc(100%-var(--tab-fade-end-clear)))] [--tab-fade-end-clear:0px] [--tab-fade-end:0px] [--tab-fade-start-clear:0px] [--tab-fade-start:0px] group-data-[overflow-end=true]/tab-strip:[--tab-fade-end-clear:1.75rem] group-data-[overflow-end=true]/tab-strip:[--tab-fade-end:3.25rem] group-data-[overflow-start=true]/tab-strip:[--tab-fade-start-clear:1.75rem] group-data-[overflow-start=true]/tab-strip:[--tab-fade-start:3.25rem] [&::-webkit-scrollbar]:hidden"
          >
            <TabsList
              ref={tabList}
              variant="line"
              aria-label="Conversation views"
              className="h-full"
            >
              <TabsTrigger
                value="messages"
                className="h-10 shrink-0 px-2 after:bottom-1!"
              >
                <IconMessageCircle />
                Messages
              </TabsTrigger>
              {canvases.data?.map((canvas) => (
                <TabsTrigger
                  key={canvas.id}
                  value={canvas.id}
                  onPointerEnter={() => prefetchCanvas(canvas.id)}
                  onPointerLeave={cancelPrefetch}
                  onFocus={() => prefetchCanvas(canvas.id)}
                  onBlur={cancelPrefetch}
                  className="h-10 max-w-48 shrink-0 px-2 after:bottom-1!"
                >
                  <RoomTabCanvasIcon canvas={canvas} />
                  <span className="truncate">{canvas.title}</span>
                </TabsTrigger>
              ))}
              <TabsTrigger
                value="files"
                className="h-10 shrink-0 px-2 after:bottom-1!"
              >
                <IconPaperclip />
                Files &amp; links
              </TabsTrigger>
            </TabsList>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Scroll tabs left"
            onClick={() => scrollTabs('prev')}
            className="text-muted-foreground hover:text-foreground pointer-events-none invisible absolute left-0 z-10 scale-95 rounded-full opacity-0 transition-[opacity,transform,visibility] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[overflow-start=true]/tab-strip:pointer-events-auto group-data-[overflow-start=true]/tab-strip:visible group-data-[overflow-start=true]/tab-strip:scale-100 group-data-[overflow-start=true]/tab-strip:opacity-100"
          >
            <IconChevronLeft />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Scroll tabs right"
            onClick={() => scrollTabs('next')}
            className="text-muted-foreground hover:text-foreground pointer-events-none invisible absolute right-0 z-10 scale-95 rounded-full opacity-0 transition-[opacity,transform,visibility] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[overflow-end=true]/tab-strip:pointer-events-auto group-data-[overflow-end=true]/tab-strip:visible group-data-[overflow-end=true]/tab-strip:scale-100 group-data-[overflow-end=true]/tab-strip:opacity-100"
          >
            <IconChevronRight />
          </Button>
        </div>
        <RoomTabsAddMenu roomId={roomId} onCreated={selectTab} />
      </div>

      {banner}

      <TabsContent
        value="messages"
        keepMounted
        className="flex min-h-0 flex-col data-hidden:hidden"
      >
        {children}
      </TabsContent>

      {mountedCanvases.map((canvasId) => (
        <TabsContent
          key={canvasId}
          value={canvasId}
          keepMounted
          className="flex min-h-0 flex-col data-hidden:hidden"
        >
          <CanvasViewById
            canvasId={canvasId}
            expectedRoomId={roomId}
            active={active === canvasId}
            onDeleted={() => handleDeleted(canvasId)}
          />
        </TabsContent>
      ))}

      <TabsContent value="files" className="flex min-h-0 flex-col">
        <RoomLibrary key={roomId} roomId={roomId} onOpenCanvas={selectTab} />
      </TabsContent>

      {active === null && tab !== 'messages' && (
        <TabsContent value={tab} className="flex min-h-0 flex-col">
          <CanvasViewSkeleton />
        </TabsContent>
      )}
    </Tabs>
  );
}
