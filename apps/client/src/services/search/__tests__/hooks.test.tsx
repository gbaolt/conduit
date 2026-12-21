// @vitest-environment jsdom
import type { IssueHit, IssueHitRow } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { stream } = vi.hoisted(() => ({
  stream: {
    spec: null as unknown,
    onRows: null as ((rows: IssueHitRow[]) => void) | null,
  },
}));

vi.mock('@/services/messages/live', async (original) => ({
  utcTimestamp: (await original<typeof live>()).utcTimestamp,
  useLiveRows: (
    spec: unknown,
    _schema: unknown,
    onRows: (rows: IssueHitRow[]) => void
  ) => {
    stream.spec = spec;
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

import type * as live from '@/services/messages/live';

import { useLiveIssueHits } from '../hooks';

const hit = (id: string, updatedAt: string): IssueHit => ({
  id,
  key: `ENG-${id}`,
  title: `Issue ${id}`,
  status: 'TODO',
  priority: 'NONE',
  room: { id: 'r1', name: 'eng', kind: 'channel' },
  assignee: null,
  updatedAt: new Date(`${updatedAt}Z`),
});

let queryClient: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;

function watch(hits: IssueHit[]) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useLiveIssueHits(hits), { wrapper });
  const deliver = (rows: IssueHitRow[]) => act(() => stream.onRows!(rows));
  return { view, deliver };
}

beforeEach(() => {
  queryClient = new QueryClient();
  invalidate = vi
    .spyOn(queryClient, 'invalidateQueries')
    .mockResolvedValue(undefined);
});

describe('useLiveIssueHits', () => {
  const hits = [
    hit('1', '2026-12-20T10:00:00.123'),
    hit('2', '2026-12-20T10:00:00.500'),
  ];

  it('asks only for the ids on screen, and shows every hit until the stream answers', () => {
    const { view } = watch(hits);
    expect(stream.spec).toEqual({ kind: 'issueHits', issueIds: ['1', '2'] });
    expect(view.result.current).toBeNull();
  });

  it('keeps hits that are unchanged, without a refetch', () => {
    const { view, deliver } = watch(hits);
    deliver([
      { id: '1', updatedAt: '2026-12-20 10:00:00.123' },
      { id: '2', updatedAt: '2026-12-20 10:00:00.5' },
    ]);
    expect([...view.result.current!]).toEqual(['1', '2']);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('hides a hit the moment it is deleted or its room is lost, and refetches', () => {
    const { view, deliver } = watch(hits);
    deliver([{ id: '2', updatedAt: '2026-12-20 10:00:00.5' }]);
    expect([...view.result.current!]).toEqual(['2']);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['search'] });
  });

  it('refetches an edited hit, and on a reconnect that brings a change missed offline', () => {
    const { deliver } = watch(hits);
    deliver([
      { id: '1', updatedAt: '2026-12-20 10:00:00.123' },
      { id: '2', updatedAt: '2026-12-20 10:00:00.5' },
    ]);
    deliver([
      { id: '1', updatedAt: '2026-12-20 10:05:00' },
      { id: '2', updatedAt: '2026-12-20 10:00:00.5' },
    ]);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
