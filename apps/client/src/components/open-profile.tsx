'use client';

import { parseAsString, useQueryState } from 'nuqs';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

/** Opens a member's profile panel. Its identity never changes, so memoized rows can read it. */
const OpenProfile = createContext<((userId: string) => void) | null>(null);

export const useOpenProfile = () => use(OpenProfile);

/** What the panel needs from whoever opened it. Only the panel reads it. */
export const OpenProfileRequest = createContext<{
  /** Goes up on each open, so a panel another one covered comes back to the front. */
  count: number;
  /** Closes the panel and gives focus back to what opened it. */
  close: () => void;
}>({ count: 0, close: () => {} });

export function OpenProfileProvider({ children }: { children: ReactNode }) {
  const [, setProfile] = useQueryState('profile', parseAsString);
  const [count, setCount] = useState(0);
  const opener = useRef<HTMLElement | null>(null);

  const open = useCallback(
    (userId: string) => {
      const active = document.activeElement;
      opener.current =
        active instanceof HTMLElement && !active.closest('[aria-hidden]')
          ? active
          : null;
      setCount((current) => current + 1);
      void setProfile(userId);
    },
    [setProfile]
  );
  const close = useCallback(() => {
    void setProfile(null).then(() =>
      requestAnimationFrame(() => {
        if (opener.current?.isConnected) opener.current.focus();
      })
    );
  }, [setProfile]);
  const request = useMemo(() => ({ count, close }), [count, close]);

  return (
    <OpenProfile value={open}>
      <OpenProfileRequest value={request}>{children}</OpenProfileRequest>
    </OpenProfile>
  );
}
