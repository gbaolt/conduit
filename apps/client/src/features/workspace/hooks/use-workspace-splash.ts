import { useSyncExternalStore } from 'react';

import {
  readSplash,
  SPLASH_CONNECTING,
  subscribeSplash,
} from '../lib/workspace-splash-store';
import type { WorkspaceTransition } from '../lib/workspace-transition';

/** One slice of the splash's state. A component re-renders only when its slice changes. */
export function useWorkspaceSplash<T>(
  select: (state: WorkspaceTransition) => T
) {
  return useSyncExternalStore(
    subscribeSplash,
    () => select(readSplash()),
    () => select(SPLASH_CONNECTING)
  );
}
