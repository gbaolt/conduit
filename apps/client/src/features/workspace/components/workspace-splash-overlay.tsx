'use client';

import { useWorkspaceSplash } from '../hooks/use-workspace-splash';
import { endSplashExit } from '../lib/workspace-splash-store';
import { WorkspaceSplash, WorkspaceSplashStatus } from './workspace-splash';

/**
 * The one splash for the dashboard's whole life, rendered above its Suspense boundary so the server's first
 * paint and every later phase are the same element and the aurora mounts once per splash. It reads only the
 * phase: the status is read further down, by `WorkspaceSplashOverlayStatus`.
 */
export function WorkspaceSplashOverlay() {
  const phase = useWorkspaceSplash((state) => state.phase);

  if (phase === 'idle') return null;

  return (
    <WorkspaceSplash phase={phase} onExited={endSplashExit}>
      <WorkspaceSplashOverlayStatus />
    </WorkspaceSplash>
  );
}

function WorkspaceSplashOverlayStatus() {
  const state = useWorkspaceSplash((current) => current);

  if (state.phase === 'idle') return null;

  return (
    <WorkspaceSplashStatus
      workspace={state.phase === 'entering' ? null : state.target}
      progress={state.progress}
      status={state.status}
      exiting={state.phase === 'exiting'}
    />
  );
}
