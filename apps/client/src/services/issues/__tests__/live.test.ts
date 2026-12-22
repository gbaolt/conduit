import type { Message } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { orpc } from '@/lib/orpc';

import { trackIssueCards } from '../live';

const card = (
  issueId: string,
  updatedAt: number,
  deletedAt: number | null = null
) =>
  ({
    id: `m-${issueId}`,
    issueId,
    updatedAt: new Date(updatedAt),
    deletedAt: deletedAt === null ? null : new Date(deletedAt),
  }) as Message;

describe('trackIssueCards', () => {
  it('refetches issues and profiles when a card row is new, rewritten or deleted, and not for a row it has seen', () => {
    const queryClient = new QueryClient();
    const room = `room-${Math.random()}`;
    const keys = [orpc.issues.list.key(), orpc.profiles.get.key()];
    const refetches = (message: Message) => {
      for (const key of keys) queryClient.setQueryData(key, {});
      trackIssueCards(queryClient, room, [message]);
      return keys.map((key) => queryClient.getQueryState(key)?.isInvalidated);
    };

    expect(refetches(card('i1', 1))).toEqual([true, true]);
    expect(refetches(card('i1', 1))).toEqual([false, false]);
    // A label-only edit rewrites the card with the same text but a newer updatedAt.
    expect(refetches(card('i1', 2))).toEqual([true, true]);
    expect(refetches(card('i1', 3, 3))).toEqual([true, true]);
  });

  it('ignores ordinary messages', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    expect(
      trackIssueCards(queryClient, `room-${Math.random()}`, [
        { ...card('x', 1), issueId: null },
      ])
    ).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
