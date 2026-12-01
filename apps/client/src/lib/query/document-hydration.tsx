'use client';

import { type DehydratedState, HydrationBoundary } from '@tanstack/react-query';
import { type ReactNode, use, useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * Hydrates `state` only while the page hydrates a document load, so `children` render with the server's
 * data. Mounted by a soft navigation, it renders `children` at once from the browser's query cache and
 * never waits on `state`. The tree is the same either way, so the server's answer never remounts it.
 */
export function DocumentHydration({
  state,
  children,
}: {
  state: Promise<DehydratedState>;
  children: ReactNode;
}) {
  const hydrating = useSyncExternalStore(
    subscribe,
    () => false,
    () => true
  );
  return (
    <HydrationBoundary state={hydrating ? use(state) : undefined}>
      {children}
    </HydrationBoundary>
  );
}
