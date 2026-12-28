'use client';

import {
  type LiveStream,
  type Message,
  MessageSchema,
  realtimeErrors,
} from '@conduit/contract';
import {
  createRealtimeClient,
  pgTypeOids,
  QueryRefreshController,
  type RawLiveQuerySubscription,
  type RawLiveQueryUpdate,
  type RealtimeClient,
  type SealedLiveQuery,
} from '@neon/realtime/client';
import { ORPCError } from '@orpc/client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';
import type { ZodType } from 'zod';

import { client } from '@/lib/orpc';
import { trackIssueCards } from '@/services/issues/live';

import { cacheMessages, pinnedIsStale, pinnedQuery } from './queries';
import { realtimeSocketFactory } from './realtime-socket';

type LiveRow = Record<string, unknown>;
type LiveSubscription = RawLiveQuerySubscription<LiveRow>;

/**
 * `since` starts this far before the page load, so a skewed clock cannot drop a change. Rows seen twice are merged by id.
 * It also replays the edits a cached log missed while closed, because React Query drops an unused log after 5 minutes,
 * its default `gcTime`. Raise `gcTime` and this must grow with it.
 */
const SINCE_MARGIN_MS = 5 * 60 * 1000;
const AWAIT_TXID_MS = 5000;

export type LiveStatus = 'connecting' | 'live' | 'offline';

// Prisma stores `timestamp(3)` in UTC, and the client would otherwise read the text in the browser's zone.
export const utcTimestamp = (value: string) =>
  new Date(`${value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')}Z`);

const realtimeClients = new Map<string, RealtimeClient>();

function realtimeClient(url: string) {
  let existing = realtimeClients.get(url);
  if (!existing) {
    existing = createRealtimeClient({
      url,
      parsers: { [pgTypeOids.timestamp]: utcTimestamp },
      webSocketFactory: realtimeSocketFactory(),
    });
    realtimeClients.set(url, existing);
  }
  return existing;
}

/** Open streams by key: a channel's id, or `threadStreamKey` for a thread. */
const subscriptions = new Map<string, LiveSubscription>();

export const threadStreamKey = (parentId: string) => `thread:${parentId}`;

/** Resolves once the open stream has applied the transaction. Resolves at once when no stream is live. */
export async function awaitLiveTransaction(streamKey: string, txid: string) {
  const subscription = subscriptions.get(streamKey);
  if (subscription?.getState().status !== 'live') return;
  await subscription.awaitTxId(txid, AWAIT_TXID_MS).catch(() => undefined);
}

function toMessages(rows: readonly LiveRow[]) {
  const messages: Message[] = [];
  for (const row of rows) {
    const parsed = MessageSchema.safeParse(row);
    if (parsed.success) messages.push(parsed.data);
  }
  return messages;
}

const retryDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

type SealedStream = SealedLiveQuery<LiveRow> & { url: string };

/** A seal refused for one of these codes fails the same way on every retry. */
export type LiveStreamRefusal = keyof typeof realtimeErrors;

/** FORBIDDEN (an Arcjet denial, or no active workspace) is transient, so it is retried rather than refused. */
const refusalOf = (error: unknown): LiveStreamRefusal | null =>
  error instanceof ORPCError && Object.hasOwn(realtimeErrors, error.code)
    ? (error.code as LiveStreamRefusal)
    : null;

/**
 * The one place realtime enters the client. Seals the stream, subscribes, renews the capability
 * before it expires, and reconnects with backoff. Returns the function that stops it.
 * Without Realtime configured the status stays `offline`.
 */
function openSealedStream<
  Subscription extends RawLiveQuerySubscription<LiveRow>,
>({
  stream,
  onStatus,
  subscribe,
  listen,
  onSubscription,
  onRefused,
}: {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  subscribe: (realtime: RealtimeClient, sealed: SealedStream) => Subscription;
  listen: (subscription: Subscription, retry: () => void) => () => void;
  onSubscription?: (subscription: Subscription | null) => void;
  onRefused?: (refusal: LiveStreamRefusal) => void;
}) {
  let stopped = false;
  let refused = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryAttempt = 0;
  let teardown: (() => void) | undefined;

  const seal = async (): Promise<SealedStream> =>
    client.realtime.seal({ stream });

  const handleRefusal = (refusal: LiveStreamRefusal) => {
    if (refused) return;
    refused = true;
    stopped = true;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    teardown?.();
    teardown = undefined;
    onStatus('offline');
    onRefused?.(refusal);
  };

  const connect = async (attempt: number) => {
    const retry = () => {
      if (stopped || refused) return;
      teardown?.();
      teardown = undefined;
      onStatus('offline');
      retryAttempt = attempt + 1;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void connect(retryAttempt);
      }, retryDelay(attempt));
    };

    let sealed: SealedStream;
    try {
      sealed = await seal();
    } catch (error) {
      if (stopped) return;
      const refusal = refusalOf(error);
      if (refusal) {
        handleRefusal(refusal);
        return;
      }
      retry();
      return;
    }
    if (stopped) return;

    const subscription = subscribe(realtimeClient(sealed.url), sealed);
    const controller = new QueryRefreshController<LiveRow>({
      query: sealed,
      refreshQuery: async () => {
        try {
          return await seal();
        } catch (error) {
          const refusal = refusalOf(error);
          if (refusal) handleRefusal(refusal);
          throw error;
        }
      },
      renewSubscription: (next) => subscription.renew(next),
      onRefreshExhausted: () => {
        if (stopped || refused) return;
        retry();
      },
    });
    controller.setSubscription(subscription);
    controller.start();
    onSubscription?.(subscription);

    const stopListening = listen(subscription, retry);

    teardown = () => {
      stopListening();
      controller.stop();
      subscription.unsubscribe();
      onSubscription?.(null);
    };
  };

  /** A reconnect waiting out its backoff goes as soon as the browser is back online. */
  const retryOnOnline = () => {
    if (stopped || refused || retryTimer === undefined) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    void connect(retryAttempt);
  };
  const browser = typeof window === 'undefined' ? null : window;
  browser?.addEventListener('online', retryOnOnline);

  void connect(0);

  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    browser?.removeEventListener('online', retryOnOnline);
    teardown?.();
  };
}

function openLiveStream({
  stream,
  onStatus,
  onRows,
  onSubscription,
  onRefused,
}: {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  /** Every row the query returns now, and again after each change. */
  onRows: (rows: readonly LiveRow[]) => void;
  /** The open subscription, and null once it closes. */
  onSubscription?: (subscription: LiveSubscription | null) => void;
  onRefused?: (refusal: LiveStreamRefusal) => void;
}) {
  return openSealedStream({
    stream,
    onStatus,
    onSubscription,
    onRefused,
    subscribe: (realtime, sealed) => realtime.subscribe<LiveRow>(sealed),
    listen: (subscription, retry) =>
      subscription.onChange((snapshot) => {
        if (snapshot.status === 'error') {
          retry();
          return;
        }
        onStatus(snapshot.status === 'live' ? 'live' : 'connecting');
        if (snapshot.data) onRows(snapshot.data);
      }),
  });
}

export type RawLiveUpdate = RawLiveQueryUpdate<LiveRow>;

/**
 * A stream whose caller owns the rows: a complete `rows` result on every (re)subscription, then
 * incremental `changes`. Seal, renewal and retry match `useLiveRows`, except that a refused seal
 * stops the stream and reaches `onRefused`. Returns the function that stops it.
 */
export function openRawLiveStream({
  stream,
  onStatus,
  onUpdate,
  onRefused,
  onSubscription,
}: {
  stream: LiveStream;
  onStatus: (status: LiveStatus) => void;
  onUpdate: (update: RawLiveUpdate) => void;
  onRefused?: (refusal: LiveStreamRefusal) => void;
  onSubscription?: (subscription: LiveSubscription | null) => void;
}) {
  return openSealedStream({
    stream,
    onStatus,
    onRefused,
    onSubscription,
    subscribe: (realtime, sealed) =>
      realtime.subscribe<LiveRow>(sealed, { materialize: false }),
    listen: (subscription, retry) => {
      const stopState = subscription.onStateChange((state) => {
        if (state.status === 'error') {
          retry();
          return;
        }
        onStatus(state.status === 'live' ? 'live' : 'connecting');
      });
      const stopUpdates = subscription.onUpdate(onUpdate);
      return () => {
        stopState();
        stopUpdates();
      };
    },
  });
}

/**
 * The conversation stream, or the thread stream when `parentId` is set. Writes each change into the
 * cached message pages. History and sending still work while the status is `offline`.
 */
export function useLiveStream(roomId: string, parentId?: string): LiveStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');

  useEffect(() => {
    const since = new Date(Date.now() - SINCE_MARGIN_MS);
    const streamKey = parentId ? threadStreamKey(parentId) : roomId;

    return openRawLiveStream({
      stream: parentId
        ? { kind: 'thread', roomId, parentId, since }
        : { kind: 'conversation', roomId, since },
      onStatus: setStatus,
      onUpdate: (update) => {
        const rawRows =
          update.type === 'rows'
            ? update.rows.map((entry) => entry.row)
            : update.changes.flatMap((change) =>
                change.type === 'upsert' ? [change.row] : []
              );
        const messages = toMessages(rawRows);
        if (messages.length === 0) return;
        cacheMessages(queryClient, messages);
        if (!parentId) trackIssueCards(queryClient, roomId, messages);
        const pinnedKey = pinnedQuery(roomId).queryKey;
        if (pinnedIsStale(queryClient.getQueryData(pinnedKey), messages)) {
          void queryClient.invalidateQueries({ queryKey: pinnedKey });
        }
      },
      onSubscription: (subscription) => {
        if (subscription) subscriptions.set(streamKey, subscription);
        else if (subscriptions.get(streamKey)) subscriptions.delete(streamKey);
      },
    });
  }, [roomId, parentId, queryClient]);

  return status;
}

/** A stream that needs nothing from the client but which conversation it is about. */
export type LiveStreamSpec =
  | { kind: 'sidebar' }
  | { kind: 'presence' }
  | { kind: 'feed' }
  | { kind: 'typing'; roomId: string }
  | { kind: 'canvasActivity'; canvasId: string }
  | { kind: 'issueHits'; issueIds: string[] };

/**
 * Any stream other than the conversation. `onRows` gets the rows that match `schema`,
 * as the full current result each time. Pass `null` to stay closed, such as before a workspace is active.
 */
export function useLiveRows<Row>(
  spec: LiveStreamSpec | null,
  schema: ZodType<Row>,
  onRows: (rows: Row[]) => void
): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const key = spec ? JSON.stringify(spec) : null;
  const handleRows = useEffectEvent((rows: readonly LiveRow[]) => {
    const parsed: Row[] = [];
    for (const row of rows) {
      const result = schema.safeParse(row);
      if (result.success) parsed.push(result.data);
    }
    onRows(parsed);
  });

  useEffect(() => {
    if (!key) return;
    const parsedSpec = JSON.parse(key) as LiveStreamSpec;
    const stream: LiveStream =
      parsedSpec.kind === 'typing'
        ? { ...parsedSpec, since: new Date(Date.now() - SINCE_MARGIN_MS) }
        : parsedSpec;

    return openLiveStream({
      stream,
      onStatus: setStatus,
      onRows: (rows) => handleRows(rows),
    });
  }, [key]);

  return status;
}
