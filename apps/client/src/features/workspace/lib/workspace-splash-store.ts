import { readWorkspaceEntry } from './workspace-entry';
import type { WorkspaceTransition } from './workspace-transition';

/** What the server renders, before the dashboard's data streams in. */
export const SPLASH_CONNECTING: WorkspaceTransition = {
  phase: 'entering',
  progress: 15,
  status: 'Connecting to Conduit',
};
export const SPLASH_IDLE: WorkspaceTransition = { phase: 'idle' };

const listeners = new Set<() => void>();
let state: WorkspaceTransition | null = null;

/**
 * The splash's state, outside React so the splash can sit above the dashboard's Suspense boundary and each
 * part reads only what it shows. A load that opens straight onto the page starts idle.
 */
export function readSplash() {
  state ??=
    readWorkspaceEntry() === 'instant' ? SPLASH_IDLE : SPLASH_CONNECTING;
  return state;
}

export function writeSplash(next: WorkspaceTransition) {
  state = next;
  for (const listener of listeners) listener();
}

export function subscribeSplash(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called once the exit fade has finished on screen. A switch started during the fade keeps its splash. */
export function endSplashExit() {
  if (readSplash().phase === 'exiting') writeSplash(SPLASH_IDLE);
}
