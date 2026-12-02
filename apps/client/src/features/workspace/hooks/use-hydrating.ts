import { useSyncExternalStore } from 'react';

const subscribeNever = () => () => {};

/** True on the server and while React hydrates its HTML, false once the browser renders on its own. */
export function useHydrating() {
  return useSyncExternalStore(
    subscribeNever,
    () => false,
    () => true
  );
}
