'use client';

import {
  type IssueHitRow,
  IssueHitRowSchema,
  SEARCH_LIMIT_MAX,
} from '@conduit/contract';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { canvasIssueQuery } from '@/services/canvases/queries';
import {
  type LiveStatus,
  useLiveRows,
  utcTimestamp,
} from '@/services/messages/live';

const REGISTRY_DEBOUNCE_MS = 150;

export type CanvasIssueEmbedSnapshot = {
  presentIds: ReadonlySet<string>;
  revokedIds: readonly string[];
  changedIds: readonly string[];
};

type CanvasIssueEmbedsContextValue = {
  register: (issueId: string) => () => void;
  revokedIds: ReadonlySet<string>;
  subscribedIdSet: ReadonlySet<string>;
  liveStatus: LiveStatus;
};

type ViewerLiveState = {
  viewerId: string | undefined;
  subscribedIds: string[];
  revokedIds: ReadonlySet<string>;
  liveStatus: LiveStatus;
};

const emptyViewerState = (viewerId: string | undefined): ViewerLiveState => ({
  viewerId,
  subscribedIds: [],
  revokedIds: new Set(),
  liveStatus: 'connecting',
});

const sameArray = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((value) => b.has(value));

export const CanvasIssueEmbedsLiveContext =
  createContext<CanvasIssueEmbedsContextValue | null>(null);

/**
 * Coordinates one shared `issueHits` live stream for all visible issue embeds on a canvas.
 * Offscreen embeds stay unregistered; rapid scroll mounts coalesce into one resubscription.
 */
export function useCanvasIssueEmbedsLive(viewerId: string | undefined) {
  const queryClient = useQueryClient();
  const countsRef = useRef(new Map<string, number>());
  const revokedRef = useRef(new Set<string>());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );
  const immediatePendingRef = useRef(false);
  const [state, setState] = useState(() => emptyViewerState(viewerId));

  if (state.viewerId !== viewerId) {
    setState(emptyViewerState(viewerId));
  }

  useEffect(() => {
    revokedRef.current = new Set();
  }, [viewerId]);

  useEffect(() => () => clearTimeout(debounceTimerRef.current), []);

  const syncSubscribedIds = useCallback(() => {
    const next = [...countsRef.current.keys()]
      .sort()
      .slice(0, SEARCH_LIMIT_MAX);
    const active = new Set(countsRef.current.keys());
    let revokedChanged = false;
    for (const id of revokedRef.current) {
      if (!active.has(id)) {
        revokedRef.current.delete(id);
        revokedChanged = true;
      }
    }
    const nextRevoked = revokedChanged ? new Set(revokedRef.current) : null;
    setState((prev) => {
      const idsChanged = !sameArray(prev.subscribedIds, next);
      if (!idsChanged && !nextRevoked) return prev;
      return {
        ...prev,
        subscribedIds: idsChanged ? next : prev.subscribedIds,
        revokedIds: nextRevoked ?? prev.revokedIds,
      };
    });
  }, []);

  const scheduleSync = useCallback(
    (immediate: boolean) => {
      if (immediate || immediatePendingRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
        if (!immediatePendingRef.current) {
          immediatePendingRef.current = true;
          queueMicrotask(() => {
            immediatePendingRef.current = false;
          });
        }
        syncSubscribedIds();
        return;
      }
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = undefined;
        syncSubscribedIds();
      }, REGISTRY_DEBOUNCE_MS);
    },
    [syncSubscribedIds]
  );

  const register = useCallback(
    (issueId: string) => {
      const wasEmpty = countsRef.current.size === 0;
      countsRef.current.set(issueId, (countsRef.current.get(issueId) ?? 0) + 1);
      scheduleSync(wasEmpty);
      return () => {
        const nextCount = (countsRef.current.get(issueId) ?? 1) - 1;
        if (nextCount <= 0) countsRef.current.delete(issueId);
        else countsRef.current.set(issueId, nextCount);
        scheduleSync(false);
      };
    },
    [scheduleSync]
  );

  const onSnapshot = useCallback(
    ({ presentIds, revokedIds, changedIds }: CanvasIssueEmbedSnapshot) => {
      const nextRevoked = new Set(revokedRef.current);
      const toInvalidate = new Set(changedIds);
      for (const id of revokedIds) nextRevoked.add(id);
      for (const id of presentIds) {
        if (nextRevoked.delete(id)) toInvalidate.add(id);
      }
      revokedRef.current = nextRevoked;
      setState((prev) =>
        sameSet(prev.revokedIds, nextRevoked)
          ? prev
          : { ...prev, revokedIds: nextRevoked }
      );
      for (const id of toInvalidate) {
        void queryClient.invalidateQueries({
          queryKey: canvasIssueQuery(id).queryKey,
          exact: true,
        });
      }
    },
    [queryClient]
  );

  const onStatus = useCallback((liveStatus: LiveStatus) => {
    setState((prev) =>
      prev.liveStatus === liveStatus ? prev : { ...prev, liveStatus }
    );
  }, []);

  const hasVisible = state.subscribedIds.length > 0;
  useEffect(() => {
    if (!hasVisible || state.liveStatus === 'live') return;
    const onFocus = () => {
      for (const id of countsRef.current.keys()) {
        void queryClient.invalidateQueries({
          queryKey: canvasIssueQuery(id).queryKey,
          exact: true,
        });
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [hasVisible, state.liveStatus, queryClient]);

  const subscribedIdSet = useMemo(
    () => new Set(state.subscribedIds),
    [state.subscribedIds]
  );

  const context = useMemo<CanvasIssueEmbedsContextValue>(
    () => ({
      register,
      revokedIds: state.revokedIds,
      subscribedIdSet,
      liveStatus: state.liveStatus,
    }),
    [register, state.revokedIds, subscribedIdSet, state.liveStatus]
  );

  return {
    context,
    subscribedIds: state.subscribedIds,
    onSnapshot,
    onStatus,
  };
}

/**
 * Runs the `issueHits` stream for the active viewer. Mounted with `key={viewerId}` so switching
 * viewers resets observed timestamps and opens a fresh subscription without remounting editor content.
 */
export function useCanvasIssueHitsSubscription(
  issueIds: readonly string[],
  onSnapshot: (snapshot: CanvasIssueEmbedSnapshot) => void,
  onStatus: (status: LiveStatus) => void
) {
  const queryClient = useQueryClient();
  const observedRef = useRef(new Map<string, number>());

  useEffect(() => {
    const active = new Set(issueIds);
    for (const id of observedRef.current.keys()) {
      if (!active.has(id)) observedRef.current.delete(id);
    }
  }, [issueIds]);

  const status = useLiveRows(
    issueIds.length > 0 ? { kind: 'issueHits', issueIds: [...issueIds] } : null,
    IssueHitRowSchema,
    (rows: IssueHitRow[]) => {
      const present = new Map(
        rows.map((row) => [row.id, utcTimestamp(row.updatedAt).getTime()])
      );
      const revokedIds: string[] = [];
      const changedIds: string[] = [];

      for (const id of issueIds) {
        const updatedAt = present.get(id);
        if (updatedAt === undefined) {
          revokedIds.push(id);
          observedRef.current.delete(id);
          queryClient.setQueryData(canvasIssueQuery(id).queryKey, null);
        } else {
          const prev = observedRef.current.get(id);
          observedRef.current.set(id, updatedAt);
          if (prev !== undefined && prev !== updatedAt) changedIds.push(id);
        }
      }

      onSnapshot({
        presentIds: new Set(present.keys()),
        revokedIds,
        changedIds,
      });
    }
  );

  useEffect(() => {
    onStatus(status);
  }, [onStatus, status]);
}

/** Registers a visible canvas issue embed in the shared stream and reports its revocation and live state. */
export function useCanvasIssueEmbedLive(issueId: string) {
  const live = use(CanvasIssueEmbedsLiveContext);
  const register = live?.register;

  useEffect(() => {
    if (!register) return;
    return register(issueId);
  }, [register, issueId]);

  if (!live) {
    return { isRevoked: false, isLiveTracked: false };
  }

  return {
    isRevoked: live.revokedIds.has(issueId),
    isLiveTracked:
      live.liveStatus === 'live' && live.subscribedIdSet.has(issueId),
  };
}
