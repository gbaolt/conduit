import { useSyncExternalStore } from 'react';

/**
 * The page `/` restores when the browser loaded it. `pending` until the workspace entry has read the
 * remembered visit, then the path, or `none` for the workspace home. A page that loaded anywhere else
 * starts at `none`.
 */
export type LandingRestore = 'pending' | 'none' | { path: string };

const listeners = new Set<() => void>();
let state: LandingRestore | null = null;

function documentPath() {
  const navigation = performance.getEntriesByType('navigation')[0];
  return navigation ? new URL(navigation.name).pathname : null;
}

export function readLandingRestore(): LandingRestore {
  state ??= documentPath() === '/' ? 'pending' : 'none';
  return state;
}

function write(next: LandingRestore) {
  state = next;
  for (const listener of listeners) listener();
}

/** Settles a pending restore. Once settled or cleared, the value stays. */
export function resolveLandingRestore(path: string | null) {
  if (readLandingRestore() === 'pending') write(path ? { path } : 'none');
}

/** A later visit to `/` in this page opens the workspace home. */
export function clearLandingRestore() {
  if (readLandingRestore() !== 'none') write('none');
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const serverSnapshot = (): LandingRestore => 'pending';

export function useLandingRestore() {
  return useSyncExternalStore(subscribe, readLandingRestore, serverSnapshot);
}
