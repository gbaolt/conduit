'use client';

import {
  ResizablePanel,
  ResizablePanelGroup,
} from '@conduit/ui/components/resizable';
import { SidebarInset } from '@conduit/ui/components/sidebar';
import { cn } from '@conduit/ui/lib/utils';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { ResizeHandle } from '@/components/resize-handle';

type DockedPanel = { id: string; name?: string };

type Dock = {
  /** Bottom to top. The card shows the last one. */
  panels: readonly DockedPanel[];
  target: HTMLElement | null;
  claim: (panel: DockedPanel, under?: string) => void;
  release: (id: string) => void;
};

const DockContext = createContext<Dock | null>(null);

const CoveredContext = createContext(false);

/** Whether another panel hides the one this renders in, so nothing in it counts as seen. */
export const useSidePanelCovered = () => use(CoveredContext);

/**
 * The main card, and beside it a second card that a page fills through `SidePanel`. Panels stack, so closing the
 * newest shows the one it covered.
 */
export function SidePanelLayout({ children }: { children: ReactNode }) {
  const [panels, setPanels] = useState<readonly DockedPanel[]>([]);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const claim = useCallback(
    (panel: DockedPanel, under?: string) =>
      setPanels((current) => {
        const others = current.filter(({ id }) => id !== panel.id);
        const above = under
          ? others.findIndex(({ name }) => name === under)
          : -1;
        const at = above === -1 ? others.length : above;
        return [...others.slice(0, at), panel, ...others.slice(at)];
      }),
    []
  );
  const release = useCallback(
    (id: string) =>
      setPanels((current) => current.filter((panel) => panel.id !== id)),
    []
  );
  const dock = useMemo(
    () => ({ panels, target, claim, release }),
    [panels, target, claim, release]
  );

  return (
    <DockContext value={dock}>
      <ResizablePanelGroup
        role="group"
        aria-label="Side panel layout"
        className="min-h-0 min-w-0 flex-1 overflow-hidden pe-2 pb-2"
      >
        <ResizablePanel minSize="60%">
          <SidebarInset className="border-sidebar-border h-full min-h-0 overflow-hidden rounded-xl border">
            {children}
          </SidebarInset>
        </ResizablePanel>
        {panels.length > 0 && (
          <>
            <ResizeHandle
              aria-label="Resize side panel"
              className="w-2 bg-transparent"
            />
            <ResizablePanel defaultSize="512px" minSize="448px">
              <aside
                ref={setTarget}
                className="border-sidebar-border bg-background relative h-full overflow-hidden rounded-xl border"
              />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </DockContext>
  );
}

/**
 * Shows its children in the side card while it is mounted and no newer `SidePanel` covers it. A covered panel stays
 * mounted behind it, so it keeps its uploads, edits and scroll position.
 */
export function SidePanel({
  name,
  under,
  children,
}: {
  name?: string;
  /**
   * The name of a panel this one goes beneath when both are open. A panel claims the card again whenever its page
   * finishes loading something, and would otherwise cover one opened over it.
   */
  under?: string;
  children: ReactNode;
}) {
  const dock = use(DockContext);
  if (!dock) throw new Error('SidePanel must be used within SidePanelLayout.');
  const { panels, target, claim, release } = dock;
  const id = useId();

  // A layout effect, so the card opens in the same paint as the click. A route hidden by Activity releases it.
  useLayoutEffect(() => {
    claim({ id, name }, under);
    return () => release(id);
  }, [claim, release, id, name, under]);

  if (!target || !panels.some((panel) => panel.id === id)) return null;

  const covered = panels.at(-1)?.id !== id;
  return createPortal(
    <CoveredContext value={covered}>
      {/* Inert, not `invisible`: buttons transition `visibility`, so they would linger, then refuse focus. */}
      <div
        inert={covered}
        className={cn(
          'bg-background absolute inset-0 isolate',
          !covered && 'z-10'
        )}
      >
        {children}
      </div>
    </CoveredContext>,
    target
  );
}
