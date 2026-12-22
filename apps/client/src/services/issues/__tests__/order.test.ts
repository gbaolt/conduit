import type { Issue } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import {
  capturePositionAnchor,
  issueRank,
  type IssueWithRank,
  positionForDrop,
  repackIssuePages,
  repositionIssue,
  restoreIssuePosition,
  sortRoomIssues,
} from '../order';

const make = (
  id: string,
  status: Issue['status'] = 'TODO',
  rank?: number
): IssueWithRank =>
  ({
    id,
    key: `ENG-${id}`,
    roomId: 'room-1',
    status,
    revision: 1,
    ...(rank !== undefined ? { rank } : {}),
  }) as unknown as IssueWithRank;

describe('positionForDrop', () => {
  it('returns { top: true } when dropping into an empty status', () => {
    expect(positionForDrop(['a'], 'a', 0)).toEqual({ top: true });
    expect(positionForDrop([], 'a', 0)).toEqual({ top: true });
  });

  it('returns { beforeId } when dropping at index 0 of a populated status', () => {
    expect(positionForDrop(['c', 'a', 'b'], 'c', 0)).toEqual({
      beforeId: 'a',
    });
  });

  it('returns { afterId } when dropping after an existing issue', () => {
    expect(positionForDrop(['b', 'a', 'c'], 'a', 1)).toEqual({
      afterId: 'b',
    });
    expect(positionForDrop(['b', 'c', 'a'], 'a', 2)).toEqual({
      afterId: 'c',
    });
  });
});

describe('sortRoomIssues', () => {
  it('sorts ranked issues by ascending rank so lower rank appears first', () => {
    const sorted = sortRoomIssues([
      make('c', 'TODO', 300),
      make('a', 'TODO', 100),
      make('b', 'TODO', 200),
    ]);
    expect(sorted.map((each) => each.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps legacy unranked payloads in their server order', () => {
    const sorted = sortRoomIssues([make('c'), make('a'), make('b')]);
    expect(sorted.map((each) => each.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('repositionIssue and restoreIssuePosition', () => {
  it('moves a ranked issue with beforeId, afterId, and top while computing optimistic rank', () => {
    const initial = [
      make('a', 'TODO', 100),
      make('b', 'TODO', 200),
      make('c', 'TODO', 300),
    ];

    const toTop = repositionIssue(initial, initial[2]!, { beforeId: 'a' });
    expect(toTop.issues.map((each) => each.id)).toEqual(['c', 'a', 'b']);
    expect(issueRank(toTop.placed)).toBeLessThan(100);

    const toMiddle = repositionIssue(initial, initial[0]!, { afterId: 'b' });
    expect(toMiddle.issues.map((each) => each.id)).toEqual(['b', 'a', 'c']);
    expect(issueRank(toMiddle.placed)).toBe(250);

    const toEmpty = repositionIssue(
      initial,
      { ...initial[1]!, status: 'DONE' },
      { top: true }
    );
    expect(toEmpty.issues[0]!.id).toBe('b');
    expect(issueRank(toEmpty.placed)).toBeLessThan(100);
  });

  it('reorders and restores legacy unranked issues without inventing a rank', () => {
    const initial = [make('a'), make('b'), make('c')];
    const anchor = capturePositionAnchor(initial, 'c')!;
    const moved = repositionIssue(initial, initial[2]!, { beforeId: 'a' });
    expect(moved.issues.map((each) => each.id)).toEqual(['c', 'a', 'b']);
    expect(issueRank(moved.placed)).toBeUndefined();

    const restored = restoreIssuePosition(moved.issues, moved.placed, anchor);
    expect(restored.map((each) => each.id)).toEqual(['a', 'b', 'c']);
    expect(issueRank(restored[2]!)).toBeUndefined();
  });
});

describe('repackIssuePages', () => {
  it('preserves existing page lengths and cursors across multi-page lists', () => {
    const pages = [
      { issues: [make('a'), make('b')], nextCursor: 'c2' },
      { issues: [make('c')], nextCursor: null },
    ];
    const repacked = repackIssuePages(pages, [make('c'), make('a'), make('b')]);
    expect(repacked).toEqual([
      { issues: [make('c'), make('a')], nextCursor: 'c2' },
      { issues: [make('b')], nextCursor: null },
    ]);
  });
});
