'use client';

import { useHydrating } from '../hooks/use-hydrating';
import { WORKSPACE_ENTRY_SCRIPT } from '../lib/workspace-entry';

/**
 * Picks the page load's entry before the splash paints. It renders only into the server's HTML: a script
 * that React creates in the browser never runs, and an in-app entry reads the entry left by the last boot.
 */
export function WorkspaceSplashScript() {
  const hydrating = useHydrating();

  if (!hydrating) return null;

  return (
    <script dangerouslySetInnerHTML={{ __html: WORKSPACE_ENTRY_SCRIPT }} />
  );
}
