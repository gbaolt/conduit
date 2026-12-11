import { describe, expect, it } from 'vitest';

import {
  type BookmarkSibling,
  planBookmarkMove,
} from './prisma-room-tabs.repository';

function applyPlan(
  siblings: readonly BookmarkSibling[],
  moved: { id: string; position: number },
  updates: readonly BookmarkSibling[]
) {
  const byId = new Map(siblings.map((row) => [row.id, row.position]));
  for (const update of updates) {
    if (byId.has(update.id)) byId.set(update.id, update.position);
  }
  byId.set(moved.id, moved.position);
  return [...byId.entries()]
    .map(([id, position]) => ({ id, position }))
    .sort((a, b) => a.position - b.position);
}

describe('planBookmarkMove', () => {
  it('renumbers a folder from 0 when a bookmark moves within it', () => {
    const targetSiblings = [
      { id: 'a', position: 0 },
      { id: 'b', position: 1 },
      { id: 'c', position: 2 },
    ];

    const plan = planBookmarkMove({
      bookmarkId: 'd',
      targetFolderId: 'f1',
      position: 1,
      targetSiblings,
    });

    expect(plan.movedPosition).toBe(1);
    expect(
      applyPlan(
        targetSiblings,
        { id: 'd', position: plan.movedPosition },
        plan.siblingUpdates
      )
    ).toEqual([
      { id: 'a', position: 0 },
      { id: 'd', position: 1 },
      { id: 'b', position: 2 },
      { id: 'c', position: 3 },
    ]);
  });

  it('renumbers both folders from 0 when a bookmark moves between them', () => {
    const sourceSiblings = [
      { id: 'a', position: 0 },
      { id: 'c', position: 2 },
    ];
    const targetSiblings = [
      { id: 'x', position: 0 },
      { id: 'y', position: 1 },
    ];

    const plan = planBookmarkMove({
      bookmarkId: 'b',
      targetFolderId: 'f2',
      position: 1,
      targetSiblings,
      sourceSiblings,
    });

    expect(plan.movedPosition).toBe(1);
    expect(plan.siblingUpdates).toEqual([
      { id: 'y', position: 2 },
      { id: 'c', position: 1 },
    ]);
  });

  it('closes gaps left behind and clamps a position past the end', () => {
    const sourceSiblings = [
      { id: 'a', position: 0 },
      { id: 'c', position: 9 },
    ];
    const targetSiblings = [{ id: 't', position: 7 }];

    const plan = planBookmarkMove({
      bookmarkId: 'b',
      targetFolderId: null,
      position: 99,
      targetSiblings,
      sourceSiblings,
    });

    expect(plan.movedPosition).toBe(1);
    expect(plan.siblingUpdates).toEqual([
      { id: 't', position: 0 },
      { id: 'c', position: 1 },
    ]);
  });
});
