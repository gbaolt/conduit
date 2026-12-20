// @vitest-environment jsdom
import type { FeedStreamRow } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { stream } = vi.hoisted(() => ({
  stream: { onRows: null as ((rows: FeedStreamRow[]) => void) | null },
}));

vi.mock('@/services/messages/live', () => ({
  useLiveRows: (
    _spec: unknown,
    _schema: unknown,
    onRows: (rows: FeedStreamRow[]) => void
  ) => {
    stream.onRows = onRows;
    return 'live';
  },
}));

vi.mock('@/lib/orpc', () => ({
  client: {},
  orpc: { feed: { list: { key: () => ['feed', 'list'] } } },
}));

import { useFeedStream, useFeedUnreadCount } from '../hooks';

const row = (
  id: string,
  overrides: Partial<FeedStreamRow> = {}
): FeedStreamRow => ({
  id,
  roomId: 'r1',
  createdAt: new Date('2026-12-20T10:00:00Z'),
  readAt: null,
  issueRevision: null,
  ...overrides,
});

let queryClient: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;

function open() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => {
      useFeedStream();
      return useFeedUnreadCount();
    },
    { wrapper }
  );
  const deliver = (rows: FeedStreamRow[]) => act(() => stream.onRows!(rows));
  return { view, deliver };
}

beforeEach(() => {
  queryClient = new QueryClient();
  invalidate = vi
    .spyOn(queryClient, 'invalidateQueries')
    .mockResolvedValue(undefined);
});

describe('useFeedStream', () => {
  const read = new Date('2026-12-20T11:00:00Z');

  it('counts only unread rows for the badge, though read assignments ride along', async () => {
    const { view, deliver } = open();
    deliver([
      row('a'),
      row('b', { readAt: read, issueRevision: 3 }),
      row('c', { issueRevision: 1 }),
    ]);
    await waitFor(() => expect(view.result.current).toBe(2));
  });

  it('refetches an open Activity when a read assignment’s issue is edited', () => {
    const { deliver } = open();
    deliver([row('b', { readAt: read, issueRevision: 3 })]);
    expect(invalidate).not.toHaveBeenCalled();

    deliver([row('b', { readAt: read, issueRevision: 4 })]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['feed', 'list'] });
  });

  it('refetches when a read row goes, as on deletion or lost access, with the unread rows unchanged', () => {
    const { deliver } = open();
    deliver([row('a'), row('b', { readAt: read, issueRevision: 3 })]);
    deliver([row('a')]);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('refetches on a reconnect that delivers rows changed while offline, and not on one that delivers the same rows', () => {
    const { deliver } = open();
    const rows = [row('a'), row('b', { readAt: read, issueRevision: 3 })];
    deliver(rows);
    deliver([...rows].reverse());
    expect(invalidate).not.toHaveBeenCalled();

    deliver([row('a'), row('b', { readAt: read, issueRevision: 5 })]);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
