import type { Message } from '@conduit/contract';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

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
  it('refetches issues when a card row is new, rewritten or deleted, and not for a row it has seen', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const room = `room-${Math.random()}`;

    expect(trackIssueCards(queryClient, room, [card('i1', 1)])).toBe(true);
    expect(trackIssueCards(queryClient, room, [card('i1', 1)])).toBe(false);
    // A label-only edit rewrites the card with the same text but a newer updatedAt.
    expect(trackIssueCards(queryClient, room, [card('i1', 2)])).toBe(true);
    expect(trackIssueCards(queryClient, room, [card('i1', 3, 3)])).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(3);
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
