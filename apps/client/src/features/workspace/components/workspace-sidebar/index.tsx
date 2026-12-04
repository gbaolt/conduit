'use client';

import {
  ResizablePanel,
  ResizablePanelGroup,
} from '@conduit/ui/components/resizable';
import { cn } from '@conduit/ui/lib/utils';
import { usePathname } from 'next/navigation';
import { type ReactNode, useSyncExternalStore } from 'react';

import { listHref, useAtList } from '@/components/list-view';
import { ResizeHandle } from '@/components/resize-handle';

import {
  type Layout,
  layoutCookieValue,
  MAIN_PANEL,
  parseLayout,
  SIDEBAR_PANEL,
  writeLayoutCookie,
} from '../../lib/layout-cookie';

const subscribeNever = () => () => {};

/** The sidebar's scrolling column. Put the workspace header, its nav, and the room groups inside. */
export function WorkspaceSidebarNav({
  'aria-label': label,
  children,
}: {
  'aria-label': string;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={label}
      className="text-surface-foreground flex h-full flex-col overflow-x-hidden overflow-y-auto"
    >
      {children}
    </nav>
  );
}

/**
 * The workspace shell: a resizable sidebar beside the page. Home puts the rooms in the
 * sidebar and settings puts its menu there, so both share one width and one saved layout.
 * A phone shows one of the two: the sidebar on its list route, the page everywhere else.
 *
 * Compose it as `WorkspaceSidebar > WorkspaceSidebarPanel + WorkspaceSidebarMain`.
 */
export function WorkspaceSidebar({
  defaultLayout,
  children,
}: {
  /** The saved layout read from the request. A loading shell passes undefined and reads the browser's cookie. */
  defaultLayout: Layout | undefined;
  children: ReactNode;
}) {
  const atList = useAtList();
  // A loading shell has no request to read the cookie from, so it reads the browser's to match the saved width.
  const saved = useSyncExternalStore(
    subscribeNever,
    () => layoutCookieValue(document.cookie),
    () => undefined
  );
  const layout = defaultLayout ?? parseLayout(saved);

  return (
    <ResizablePanelGroup
      // The group reads its layout once, so a loading shell that hydrated without the cookie remounts with it.
      key={layout ? 'saved' : 'default'}
      data-view={atList ? 'list' : 'page'}
      className={atList ? 'max-md:*:last:hidden!' : 'max-md:*:not-last:hidden!'}
      defaultLayout={layout}
      onLayoutChanged={(layout, { isUserInteraction }) => {
        if (isUserInteraction) writeLayoutCookie(layout);
      }}
    >
      {children}
    </ResizablePanelGroup>
  );
}

/** The sidebar column and the handle that resizes it. */
export function WorkspaceSidebarPanel({ children }: { children: ReactNode }) {
  return (
    <>
      <ResizablePanel
        id={SIDEBAR_PANEL}
        defaultSize={300}
        minSize={240}
        maxSize={360}
        groupResizeBehavior="preserve-pixel-size"
        className="bg-pane"
      >
        {children}
      </ResizablePanel>
      <ResizeHandle className="bg-sidebar-border" />
    </>
  );
}

/** The room list the route belongs to: the DM list under `/dms`, the channels everywhere else. */
export function WorkspaceSidebarRooms({
  channels,
  dms,
}: {
  channels: ReactNode;
  dms: ReactNode;
}) {
  return listHref(usePathname()) === '/dms' ? dms : channels;
}

/** The page beside the sidebar. */
export function WorkspaceSidebarMain({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <ResizablePanel
      id={MAIN_PANEL}
      minSize={500}
      groupResizeBehavior="preserve-pixel-size"
    >
      <div className={cn('h-full overflow-y-auto', className)}>{children}</div>
    </ResizablePanel>
  );
}
