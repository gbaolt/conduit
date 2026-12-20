import type { ListIssuesInput } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { roomIssuesQuery } from '../queries';

const list = vi.hoisted(() => vi.fn());
vi.mock('@/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return {
    orpc: createTanstackQueryUtils({
      issues: {
        list: (input: unknown, options: unknown) => list(input, options),
      },
    }),
  };
});

const filters: NonNullable<ListIssuesInput['filters']> = {
  status: 'TODO',
  priority: 'HIGH',
  assigneeId: 'member',
  labelId: 'label',
  dueFrom: '2026-12-01',
  dueTo: '2026-12-31',
};

beforeEach(() => {
  list.mockReset();
});

describe('roomIssuesQuery filters', () => {
  it('sends all five filters to the server on every page', async () => {
    list
      .mockResolvedValueOnce({ issues: [], nextCursor: 'next-page' })
      .mockResolvedValueOnce({ issues: [], nextCursor: null });
    const queryClient = new QueryClient();

    const data = await queryClient.fetchInfiniteQuery({
      ...roomIssuesQuery('room', filters),
      pages: 2,
    });

    expect(data.pages).toHaveLength(2);
    expect(list).toHaveBeenNthCalledWith(
      1,
      { scope: 'room', roomId: 'room', filters, cursor: undefined, limit: 100 },
      expect.anything()
    );
    expect(list).toHaveBeenNthCalledWith(
      2,
      {
        scope: 'room',
        roomId: 'room',
        filters,
        cursor: 'next-page',
        limit: 100,
      },
      expect.anything()
    );
  });

  it.each([
    { status: 'TODO' },
    { priority: 'HIGH' },
    { assigneeId: null },
    { labelId: 'label' },
    { dueFrom: '2026-12-01' },
    { dueTo: '2026-12-31' },
    filters,
  ] satisfies NonNullable<ListIssuesInput['filters']>[])(
    'caches %j separately from the unfiltered room',
    async (selected) => {
      list.mockResolvedValue({ issues: [], nextCursor: null });
      const queryClient = new QueryClient();
      const plain = roomIssuesQuery('room');
      const filtered = roomIssuesQuery('room', selected);
      const data = await queryClient.fetchInfiniteQuery(filtered);

      expect(filtered.queryKey).not.toEqual(plain.queryKey);
      expect(queryClient.getQueryData(plain.queryKey)).toBeUndefined();
      expect(queryClient.getQueryData(filtered.queryKey)).toEqual(data);
    }
  );

  it('keeps omitted filters compatible and distinguishes different filter values', () => {
    expect(roomIssuesQuery('room').queryKey).toEqual(
      roomIssuesQuery('room', undefined).queryKey
    );
    expect(roomIssuesQuery('room', { status: 'TODO' }).queryKey).not.toEqual(
      roomIssuesQuery('room', { status: 'DONE' }).queryKey
    );
    expect(roomIssuesQuery('room', { assigneeId: null }).queryKey).not.toEqual(
      roomIssuesQuery('room', { assigneeId: 'member' }).queryKey
    );
    expect(roomIssuesQuery('room', filters).queryKey).not.toEqual(
      roomIssuesQuery('other-room', filters).queryKey
    );
  });
});
