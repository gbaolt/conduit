'use client';

import { type inferParserType, parseAsString, useQueryStates } from 'nuqs';

/**
 * What the side card shows beside the page: a `thread`, or a `room` scrolled to `message`. A thread opened
 * from the split room keeps `room`, so closing the thread returns to the room.
 * `profile` is the member whose panel stacks over either.
 */
export const splitParams = {
  thread: parseAsString,
  room: parseAsString,
  message: parseAsString,
  profile: parseAsString,
};

export const useSplit = () => useQueryStates(splitParams);

/** Opens a thread, a room or a message, and closes the profile that would cover it. */
export function useOpenSplit() {
  const [, setSplit] = useSplit();

  return (
    split: Partial<Omit<inferParserType<typeof splitParams>, 'profile'>>
  ) => setSplit({ ...split, profile: null });
}
