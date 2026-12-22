import type { Issue, UpdateIssueInput } from '@conduit/contract';

/** Where an issue moves relative to its neighbours in the target status, or to the top of an empty status. */
export type IssuePosition =
  | { beforeId: string }
  | { afterId: string }
  | { top: true };

/** Compatibility view of an issue with the backend's optional ascending rank. */
export type IssueWithRank = Issue & { rank?: number };

/** An issue update patch that may also carry a manual order position. */
export type IssueOrderPatch = UpdateIssueInput['patch'] & {
  position?: IssuePosition;
};

/** Input for updating an issue, including optional manual positioning. */
export type UpdateIssueOrderInput = Omit<UpdateIssueInput, 'patch'> & {
  patch: IssueOrderPatch;
};

export type IssuePositionAnchor = {
  index: number;
  beforeId?: string;
  afterId?: string;
  rank?: number;
};

/** Reads the finite numeric rank from an issue, or undefined for legacy unranked payloads. */
export function issueRank(issue: Issue): number | undefined {
  const rank = (issue as IssueWithRank).rank;
  return typeof rank === 'number' && Number.isFinite(rank) ? rank : undefined;
}

/** Returns a copy of `issue` with `rank` set, or without `rank` when undefined. */
export function withIssueRank(issue: Issue, rank: number | undefined): Issue {
  if (rank === undefined) {
    if (!('rank' in issue)) return issue;
    const copy = { ...(issue as IssueWithRank) };
    delete copy.rank;
    return copy;
  }
  const ranked: IssueWithRank = { ...(issue as IssueWithRank), rank };
  return ranked;
}

/**
 * Computes the server position command for dropping `movedId` at `targetIndex` in a status list.
 * Uses `{ top: true }` for empty destinations and the adjacent neighbour id otherwise.
 */
export function positionForDrop(
  orderedIds: readonly string[],
  movedId: string,
  targetIndex: number
): IssuePosition {
  const others = orderedIds.filter((id) => id !== movedId);
  if (others.length === 0) return { top: true };
  const index = Math.max(0, Math.min(targetIndex, others.length));
  if (index === 0) return { beforeId: others[0]! };
  return { afterId: others[index - 1]! };
}

/**
 * Stably sorts room issues by ascending `rank`. Legacy payloads without ranks keep their server order.
 */
export function sortRoomIssues(issues: readonly Issue[]): Issue[] {
  if (!issues.some((each) => issueRank(each) !== undefined)) return [...issues];
  return [...issues].sort((a, b) => {
    const rankA = issueRank(a) ?? Number.POSITIVE_INFINITY;
    const rankB = issueRank(b) ?? Number.POSITIVE_INFINITY;
    return rankA - rankB;
  });
}

function optimisticRankBetween(
  prev: Issue | undefined,
  next: Issue | undefined
): number | undefined {
  const prevRank = prev ? issueRank(prev) : undefined;
  const nextRank = next ? issueRank(next) : undefined;
  if (prevRank !== undefined && nextRank !== undefined && prevRank < nextRank)
    return (prevRank + nextRank) / 2;
  if (nextRank !== undefined) return nextRank - 1;
  if (prevRank !== undefined) return prevRank + 1;
  return undefined;
}

/** Captures an issue's current neighbours and rank so a failed optimistic move can restore it cleanly. */
export function capturePositionAnchor(
  issues: readonly Issue[],
  id: string
): IssuePositionAnchor | null {
  const index = issues.findIndex((each) => each.id === id);
  if (index < 0) return null;
  return {
    index,
    beforeId: issues[index + 1]?.id,
    afterId: issues[index - 1]?.id,
    rank: issueRank(issues[index]!),
  };
}

/** Places `moved` at `position` inside `issues` and computes an optimistic rank when ranked neighbours exist. */
export function repositionIssue(
  issues: readonly Issue[],
  moved: Issue,
  position: IssuePosition
): { issues: Issue[]; placed: Issue } {
  const originalIndex = issues.findIndex((each) => each.id === moved.id);
  const rest = issues.filter((each) => each.id !== moved.id);
  let insertAt: number;
  if ('top' in position) {
    const firstInStatus = rest.findIndex(
      (each) => each.status === moved.status
    );
    insertAt = firstInStatus >= 0 ? firstInStatus : 0;
  } else if ('beforeId' in position) {
    const target = rest.findIndex((each) => each.id === position.beforeId);
    insertAt =
      target >= 0 ? target : Math.max(0, Math.min(originalIndex, rest.length));
  } else {
    const target = rest.findIndex((each) => each.id === position.afterId);
    insertAt =
      target >= 0
        ? target + 1
        : Math.max(0, Math.min(originalIndex, rest.length));
  }
  const rank = optimisticRankBetween(rest[insertAt - 1], rest[insertAt]);
  const placed = rank !== undefined ? withIssueRank(moved, rank) : moved;
  const next = [...rest];
  next.splice(insertAt, 0, placed);
  return { issues: next, placed };
}

/** Moves `restored` back to its prior anchor inside `issues` without disturbing unrelated edits. */
export function restoreIssuePosition(
  issues: readonly Issue[],
  restored: Issue,
  anchor: IssuePositionAnchor
): Issue[] {
  const rest = issues.filter((each) => each.id !== restored.id);
  let insertAt = Math.max(0, Math.min(anchor.index, rest.length));
  if (anchor.beforeId) {
    const idx = rest.findIndex((each) => each.id === anchor.beforeId);
    if (idx >= 0) insertAt = idx;
  } else if (anchor.afterId) {
    const idx = rest.findIndex((each) => each.id === anchor.afterId);
    if (idx >= 0) insertAt = idx + 1;
  }
  const next = [...rest];
  next.splice(insertAt, 0, withIssueRank(restored, anchor.rank));
  return next;
}

/** Repacks a flat issue list back into existing page buckets, keeping page boundaries and cursors intact. */
export function repackIssuePages<TPage extends { issues: Issue[] }>(
  pages: readonly TPage[],
  issues: readonly Issue[]
): TPage[] {
  let offset = 0;
  return pages.map((page, index) => {
    const isLast = index === pages.length - 1;
    const slice = isLast
      ? issues.slice(offset)
      : issues.slice(offset, offset + page.issues.length);
    offset += slice.length;
    return { ...page, issues: slice };
  });
}
