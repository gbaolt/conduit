// @vitest-environment jsdom
import type { SidebarEntry } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { stream } = vi.hoisted(() => ({
  stream: {
    onRows: null as ((rows: SidebarEntry[]) => void) | null,
  },
}));

vi.mock('@/services/messages/live', () => ({
  useLiveRows: (
    _spec: unknown,
    _schema: unknown,
    onRows: (rows: SidebarEntry[]) => void
  ) => {
    stream.onRows = onRows;
    return 'live';
  },
}));

vi.mock('@/lib/orpc', () => {
  const procedure = (path: string[]): unknown =>
    new Proxy(() => {}, {
      get: (_, name: string) =>
        name === 'key' ? () => path : procedure([...path, name]),
    });
  return { client: procedure(['client']), orpc: procedure([]) };
});

import { orpc } from '@/lib/orpc';
import { canvasIssueQuery } from '@/services/canvases/queries';

import { useSidebarStream } from '../hooks';

const entry = (roomId: string): SidebarEntry => ({
  roomId,
  lastMessageAt: null,
  joinedAt: new Date('2026-12-01T00:00:00.000Z'),
  lastReadAt: null,
  hasDraft: false,
  mutedAt: null,
  lastAuthorId: null,
  lastBody: null,
});

let queryClient: QueryClient;

function mountStream() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  renderHook(() => useSidebarStream(), { wrapper });
  return (rows: SidebarEntry[]) => act(() => stream.onRows!(rows));
}

function seedIssueQueries() {
  const listKey = orpc.issues.list.key();
  const getKey = orpc.issues.get.key();
  const canvasEmbedKey = canvasIssueQuery('issue-1').queryKey;
  queryClient.setQueryData(listKey, { pages: [] });
  queryClient.setQueryData(getKey, { id: 'issue-1' });
  queryClient.setQueryData(canvasEmbedKey, null);
  return { listKey, getKey, canvasEmbedKey };
}

beforeEach(() => {
  queryClient = new QueryClient();
});

describe('useSidebarStream', () => {
  it.each([
    ['joins', ['r1'], ['r1', 'r2']],
    ['leaves', ['r1', 'r2'], ['r1']],
  ])(
    'refreshes profiles when the viewer %s a room',
    (_change, before, after) => {
      const profileKey = orpc.profiles.key();
      queryClient.setQueryData(profileKey, {});
      const deliver = mountStream();
      deliver(before.map(entry));
      expect(queryClient.getQueryState(profileKey)?.isInvalidated).toBe(false);

      deliver(after.map(entry));
      expect(queryClient.getQueryState(profileKey)?.isInvalidated).toBe(true);
    }
  );

  it('invalidates issue queries except canvas embeds when a room disappears from the sidebar', () => {
    const { listKey, getKey, canvasEmbedKey } = seedIssueQueries();
    const deliver = mountStream();
    deliver([entry('r1'), entry('r2')]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(getKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(canvasEmbedKey)?.isInvalidated).toBe(
      false
    );

    deliver([entry('r1')]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(getKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(canvasEmbedKey)?.isInvalidated).toBe(
      false
    );
  });

  it('does not invalidate issues when a room is added or the room set is unchanged', () => {
    const { listKey, getKey, canvasEmbedKey } = seedIssueQueries();
    const deliver = mountStream();
    deliver([entry('r1')]);

    deliver([entry('r1')]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(getKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(canvasEmbedKey)?.isInvalidated).toBe(
      false
    );

    deliver([entry('r1'), entry('r2')]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(getKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(canvasEmbedKey)?.isInvalidated).toBe(
      false
    );
  });
});
