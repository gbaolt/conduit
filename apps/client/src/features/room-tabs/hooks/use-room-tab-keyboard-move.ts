import type { RoomTabKey } from '@conduit/contract';
import { useEffect, useRef, useState } from 'react';

import { moveRoomTab } from '../lib/room-tab-keys';

/** How long the keyboard rests before a run of moves is saved as one order. */
const SAVE_DELAY_MS = 400;

/**
 * Moves the focused tab one place per Ctrl+Shift+arrow press. The strip shows each move at once, but the order is
 * saved once the presses stop, so quick presses never race one another's saves. `save` gets the moved tabs in
 * their new order and calls `done` once the save settles.
 */
export function useRoomTabKeyboardMove(
  movable: RoomTabKey[] | null,
  save: (order: RoomTabKey[], done: () => void) => void
) {
  const [pending, setPending] = useState<RoomTabKey[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ pending, save });
  latest.current = { pending, save };

  const flush = () => {
    timer.current = null;
    const { pending: order, save: send } = latest.current;
    if (!order) return;
    // Clears only the order this save sent, so a press made while it was in flight stays on screen.
    send(order, () => setPending((now) => (now === order ? null : now)));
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

  const current = pending ?? movable;
  const move = (key: RoomTabKey, direction: -1 | 1) => {
    const order = current && moveRoomTab(current, key, direction);
    if (!order) return;
    setPending(order);
    latest.current.pending = order;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };

  return { order: pending, move };
}
