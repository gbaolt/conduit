'use client';

import { Tabs, TabsContent } from '@conduit/ui/components/tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useQueryState } from 'nuqs';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { CanvasViewSkeleton } from '@/features/canvases/components/canvas-view-skeleton';
import { IssuesTab } from '@/features/issues/components/issues-tab/issues-tab';
import { RoomLibrary } from '@/features/rooms/components/room-library/room-library';
import { canvasQuery, roomCanvasesQuery } from '@/services/canvases/queries';

import {
  prefetchTargetCanvasId,
  resolveRoomTab,
  type RoomCanvasIds,
  roomTabParam,
  updateMountedCanvasTabs,
} from '../../lib/room-tab';
import { RoomTabsBar } from './room-tabs-bar';
import { RoomTabAddMenu } from './strip/room-tab-add-menu';
import { RoomTabStrip } from './strip/room-tab-strip';

const CanvasViewById = dynamic(
  () =>
    import('@/features/canvases/components/canvas-view').then(
      (m) => m.CanvasViewById
    ),
  { ssr: false, loading: () => <CanvasViewSkeleton /> }
);

const PREFETCH_DWELL_MS = 120;

function warmCanvasChunks() {
  void import('@/features/canvases/components/canvas-view').catch(() => {});
  void import('@/features/canvases/components/canvas-editor/canvas-editor').catch(
    () => {}
  );
}

/**
 * The room's tabs in their saved order, then `+`, directly under a channel's or DM's header. A viewer who may edit
 * tabs drags them into a new order, which every member sees. Messages stays mounted, so switching back from a
 * canvas does not reload the stream or lose scroll position.
 */
export function RoomTabs({
  roomId,
  banner,
  customizeTabs,
  children,
}: {
  roomId: string;
  /** Optional banner rendered below the tabs bar, such as an archived channel notice. */
  banner?: ReactNode;
  /** The `+` menu's item that opens the room's Tabs page. */
  customizeTabs?: ReactNode;
  /** The room's messages. */
  children: ReactNode;
}) {
  const [tab, setTab] = useQueryState('tab', roomTabParam);
  const queryClient = useQueryClient();
  const activeRoomRef = useRef<string | null>(roomId);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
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

  useEffect(() => {
    if (!prefetchTarget) return;
    warmCanvasChunks();
    void queryClient.prefetchQuery(canvasQuery(prefetchTarget));
  }, [prefetchTarget, queryClient]);

  return (
    <Tabs
      ref={attachRoomRoot}
      value={active ?? tab}
      onValueChange={(next) => next !== null && selectTab(next)}
      className="min-h-0 flex-1 gap-0"
    >
      <RoomTabsBar
        end={
          <RoomTabAddMenu
            roomId={roomId}
            onOpenTab={selectTab}
            customize={customizeTabs}
          />
        }
      >
        <RoomTabStrip
          key={roomId}
          roomId={roomId}
          canvases={canvases.data}
          activeTab={active ?? tab}
          onOpenCanvas={selectTab}
          onPrefetchCanvas={prefetchCanvas}
          onCancelPrefetch={cancelPrefetch}
        />
      </RoomTabsBar>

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

      <TabsContent value="issues" className="flex min-h-0 flex-col">
        <IssuesTab key={roomId} roomId={roomId} />
      </TabsContent>

      {active === null && tab !== 'messages' && (
        <TabsContent value={tab} className="flex min-h-0 flex-col">
          <CanvasViewSkeleton />
        </TabsContent>
      )}
    </Tabs>
  );
}
