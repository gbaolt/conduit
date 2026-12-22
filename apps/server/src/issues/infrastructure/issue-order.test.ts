import { describe, expect, it } from 'vitest';

import {
  issueCursor,
  issueCursorWhere,
  issueSide,
  rankBetween,
} from './issue-order';

describe('issue rank allocation', () => {
  it('places an issue at either end or strictly between its neighbors', () => {
    expect(rankBetween(null, null)).toBe(0);
    expect(rankBetween(null, 0)).toBe(-1024);
    expect(rankBetween(0, null)).toBe(1024);
    expect(rankBetween(-10, 10)).toBe(0);
    expect(rankBetween(10, 11)).toBe(10.5);
  });

  it('requests a rebalance when ties or floating point precision leave no gap', () => {
    expect(rankBetween(1, 1)).toBeNull();
    expect(rankBetween(1, 1 + Number.EPSILON)).toBeNull();
    expect(rankBetween(null, -Number.MAX_VALUE)).toBeNull();
    expect(rankBetween(Number.MAX_VALUE, null)).toBeNull();
  });

  it('keeps allocating a strictly interior rank until a rebalance is needed', () => {
    let upper = 2;
    let moves = 0;
    for (; moves < 2000; moves++) {
      const next = rankBetween(1, upper);
      if (next === null) break;
      expect(next).toBeGreaterThan(1);
      expect(next).toBeLessThan(upper);
      upper = next;
    }
    expect(moves).toBeGreaterThan(0);
    expect(moves).toBeLessThan(2000);
  });
});

describe('issue cursors', () => {
  const issue = {
    id: 'issue',
    rank: 10.5,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };

  it('resumes by rank, then newest timestamp, then descending id', () => {
    expect(issueCursorWhere(issueCursor(issue))).toEqual({
      OR: [
        { rank: { gt: 10.5 } },
        { rank: 10.5, createdAt: { lt: issue.createdAt } },
        { rank: 10.5, createdAt: issue.createdAt, id: { lt: 'issue' } },
      ],
    });
    expect(issueSide(issue, 'before')).toEqual({
      OR: [
        { rank: { lt: 10.5 } },
        { rank: 10.5, createdAt: { gt: issue.createdAt } },
        { rank: 10.5, createdAt: issue.createdAt, id: { gt: 'issue' } },
      ],
    });
  });

  it('reads pre-migration cursors with the same timestamp rank as the backfill', () => {
    const cursor = Buffer.from(
      JSON.stringify([issue.createdAt.toISOString(), issue.id])
    ).toString('base64url');
    expect(issueCursorWhere(cursor)).toEqual(
      issueSide({ ...issue, rank: -issue.createdAt.getTime() }, 'after')
    );
    expect(issueCursorWhere()).toEqual({});
  });

  it.each(
    [
      [],
      [1],
      [1, 'bad-date', 'id'],
      [null, '2026-01-01', 'id'],
      [1, '2026-01-01', ''],
      [1, '2026-01-01', 'id', 'extra'],
    ].map((value) => ({ value }))
  )('rejects malformed cursor $value', ({ value }) => {
    const cursor = Buffer.from(JSON.stringify(value)).toString('base64url');
    expect(() => issueCursorWhere(cursor)).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' })
    );
  });
});
