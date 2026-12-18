import type { RoomTabKey } from '@conduit/contract';
import { useEffect, useRef, useState } from 'react';

import { moveRoomTab } from '../lib/room-tab-keys';

/** How long the keyboard rests before a run of moves is saved as one order. */
const SAVE_DELAY_MS = 400;

/** Keeps the run's order for tabs that still exist, and adds tabs that arrived during the run at the end. */
function withCurrentTabs(pending: RoomTabKey[], movable: RoomTabKey[]) {
  const kept = pending.filter((key) => movable.includes(key));
  return [...kept, ...movable.filter((key) => !kept.includes(key))];
}

/**
 * Moves the focused tab one place per Ctrl+Shift+arrow press. The strip shows each move at once, but the order is
 * saved once the presses stop, so quick presses never race one another's saves. `save` gets the moved tabs in
 * their new order and returns a promise that settles with the save. `cancel` drops the run, for a drag that
 * saves its own order.
 */
export function useRoomTabKeyboardMove(
  movable: RoomTabKey[] | null,
  save: (order: RoomTabKey[]) => Promise<unknown>
) {
  const [pending, setPending] = useState<RoomTabKey[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ pending, movable, save });
  latest.current = { pending, movable, save };

  const flush = () => {
    timer.current = null;
    const { pending: shown, movable: tabs, save: send } = latest.current;
    if (!shown) return;
    // A viewer who lost tab editing mid-run drops the run, so it can't reappear if editing comes back.
    if (!tabs) return setPending(null);
    // Clears only the order this save sent, so a press made while it was in flight stays on screen.
    void send(withCurrentTabs(shown, tabs))
      .catch(() => {})
      .finally(() => setPending((now) => (now === shown ? null : now)));
  };

  // A strip that unmounts mid-run still saves the moves it showed.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        flush();
      }
    },
    []
  );

  const order = pending && movable && withCurrentTabs(pending, movable);
  const move = (key: RoomTabKey, direction: -1 | 1) => {
    const current = order ?? movable;
    const next = current && moveRoomTab(current, key, direction);
    if (!next) return;
    setPending(next);
    latest.current.pending = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    latest.current.pending = null;
    setPending(null);
  };

  return { order, move, cancel };
}
