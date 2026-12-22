'use client';

import { useSyncExternalStore } from 'react';

import { useSidePanelCovered } from '@/components/side-panel';

function subscribeToPageVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** Whether the viewer can see this conversation: the tab is in front and no other side panel covers it. */
export function useOnScreen() {
  const covered = useSidePanelCovered();
  const pageVisible = useSyncExternalStore(
    subscribeToPageVisibility,
    () => document.visibilityState === 'visible',
    () => false
  );
  return pageVisible && !covered;
}
