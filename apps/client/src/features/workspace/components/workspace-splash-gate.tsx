'use client';

import type { ReactNode } from 'react';

import { useWorkspaceSplash } from '../hooks/use-workspace-splash';

/**
 * Unmounts the active workspace tree during a switch so stale room queries never refetch against the new
 * workspace. It mounts the new one once its route opens, while the splash still covers it, so the long first
 * render of the dashboard finishes before the splash starts to fade.
 */
export function WorkspaceSplashGate({ children }: { children: ReactNode }) {
  const hidden = useWorkspaceSplash(
    (state) => state.phase === 'switching' && !state.opened
  );

  if (hidden) return null;

  return children;
}
