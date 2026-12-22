import type { Issue, ListIssuesInput } from '@conduit/contract';
import type {
  InfiniteData,
  QueryClient,
  QueryKey,
} from '@tanstack/react-query';

import { orpc } from '@/lib/orpc';
import { invalidateProfiles } from '@/services/profiles/queries';

import {
  capturePositionAnchor,
  type IssueOrderPatch,
  type IssuePosition,
  type IssuePositionAnchor,
  repackIssuePages,
  repositionIssue,
  restoreIssuePosition,
  sortRoomIssues,
} from './order';

type IssuePage = { issues: Issue[]; nextCursor: string | null };
export type IssuePages = InfiniteData<IssuePage, string | undefined>;

export type WorkspaceIssuesScope = 'assigned' | 'created' | 'unassigned';

export const workspaceIssuesQuery = (
  scope: WorkspaceIssuesScope,
  filters?: ListIssuesInput['filters']
) =>
  orpc.issues.list.infiniteOptions({
    input: (cursor: string | undefined) => ({
      scope,
      ...(filters && { filters }),
      cursor,
      limit: 100,
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** A channel's issues, newest first, a hundred to a page. */
export const roomIssuesQuery = (
  roomId: string,
  filters?: ListIssuesInput['filters']
) =>
  orpc.issues.list.infiniteOptions({
    input: (cursor: string | undefined) => ({
      scope: 'room' as const,
      roomId,
      ...(filters && { filters }),
      cursor,
      limit: 100,
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** An issue by its key, such as `ENG-42`. An issue the viewer cannot read answers NOT_FOUND, which retrying never changes. */
export const issueQuery = (key: string) =>
  orpc.issues.get.queryOptions({ input: { key }, retry: false, gcTime: 0 });

/** An issue's changes, newest first. */
export const issueHistoryQuery = (id: string) =>
  orpc.issues.history.infiniteOptions({
    gcTime: 0,
    input: (cursor: number | undefined) => ({ id, cursor, limit: 30 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** The loaded issues of every page, in the server's order, deduplicated across page shifts. */
export function flattenIssues(data: IssuePages | undefined): Issue[] {
  if (!data) return [];
  const seen = new Set<string>();
  const issues: Issue[] = [];
  for (const page of data.pages) {
    for (const issue of page.issues) {
      if (seen.has(issue.id)) continue;
      seen.add(issue.id);
      issues.push(issue);
    }
  }
  return issues;
}

function isRoomListQuery(queryKey: QueryKey, roomId: string): boolean {
  const meta = queryKey[1] as
    | { input?: { scope?: unknown; roomId?: unknown } }
    | undefined;
  return meta?.input?.scope === 'room' && meta.input.roomId === roomId;
}

function replaceInPages(data: IssuePages, issue: Issue): IssuePages {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      issues: page.issues.map((each) =>
        each.id === issue.id && each.revision <= issue.revision ? issue : each
      ),
    })),
  };
}

/** Swaps a newer copy of an issue into every cache that holds it. An older revision never replaces a newer one. */
export function storeIssue(queryClient: QueryClient, issue: Issue) {
  queryClient.setQueryData(
    issueQuery(issue.key).queryKey,
    (current: Issue | undefined) =>
      current && current.revision > issue.revision ? current : issue
  );
  const ranked = issue.rank !== undefined;
  for (const [queryKey, data] of queryClient.getQueriesData<IssuePages>({
    queryKey: orpc.issues.list.key(),
  })) {
    if (!data) continue;
    const replaced = replaceInPages(data, issue);
    if (ranked && isRoomListQuery(queryKey, issue.roomId)) {
      const flat = replaced.pages.flatMap((page) => page.issues);
      queryClient.setQueryData<IssuePages>(queryKey, {
        ...replaced,
        pages: repackIssuePages(replaced.pages, sortRoomIssues(flat)),
      });
    } else {
      queryClient.setQueryData<IssuePages>(queryKey, replaced);
    }
  }
}

/** Applies a pending position to every cached room list that holds the issue. */
export function positionCachedIssue(
  queryClient: QueryClient,
  issue: Issue,
  position: IssuePosition
) {
  for (const [queryKey, data] of queryClient.getQueriesData<IssuePages>({
    queryKey: orpc.issues.list.key(),
  })) {
    if (!data || !isRoomListQuery(queryKey, issue.roomId)) continue;
    const flat = data.pages.flatMap((page) => page.issues);
    if (!flat.some((each) => each.id === issue.id)) continue;
    const { issues: nextFlat } = repositionIssue(flat, issue, position);
    queryClient.setQueryData<IssuePages>(queryKey, {
      ...data,
      pages: repackIssuePages(data.pages, nextFlat),
    });
  }
}

/** The issue with a pending patch applied. A new label has no id yet, so its name stands in until the server answers. */
export function applyIssuePatch(
  issue: Issue,
  { labels, position: _position, ...fields }: IssueOrderPatch
): Issue {
  return {
    ...issue,
    ...fields,
    ...(labels && {
      labels: labels.map(
        (label) =>
          issue.labels.find((each) => each.name === label.name) ?? {
            ...label,
            id: `pending:${label.name}`,
          }
      ),
    }),
  };
}

/** Finds an issue in the detail cache first, falling back to any cached list page. */
export function findCachedIssue(
  queryClient: QueryClient,
  id: string
): Issue | undefined {
  const detail = queryClient
    .getQueriesData<Issue | null>({ queryKey: orpc.issues.get.key() })
    .find(([, issue]) => issue?.id === id)?.[1];
  if (detail) return detail;
  for (const [, data] of queryClient.getQueriesData<IssuePages>({
    queryKey: orpc.issues.list.key(),
  })) {
    for (const page of data?.pages ?? []) {
      const found = page.issues.find((each) => each.id === id);
      if (found) return found;
    }
  }
  return undefined;
}

function writePatchedIssue(queryClient: QueryClient, issue: Issue) {
  queryClient.setQueryData(
    issueQuery(issue.key).queryKey,
    (current: Issue | undefined) => {
      if (!current) return undefined;
      return current.revision > issue.revision ? current : issue;
    }
  );
  queryClient.setQueriesData<IssuePages>(
    { queryKey: orpc.issues.list.key() },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          issues: page.issues.map((each) =>
            each.id === issue.id && each.revision <= issue.revision
              ? issue
              : each
          ),
        })),
      }
  );
}

/**
 * Shows a patch in every cached copy of the issue before the server answers. The returned rollback restores
 * only the fields and position this patch set, and only while they still hold its values, so a later edit survives.
 */
export function patchCachedIssue(
  queryClient: QueryClient,
  id: string,
  patch: IssueOrderPatch
) {
  const current = findCachedIssue(queryClient, id);
  if (!current) return () => {};
  const applied = applyIssuePatch(current, patch);
  const fields = Object.keys(patch).filter(
    (key) => key !== 'position'
  ) as (keyof Issue)[];

  if (!patch.position) {
    writePatchedIssue(queryClient, applied);
    return () => {
      const cached = findCachedIssue(queryClient, id);
      if (cached?.id !== id) return;
      const restored = { ...cached };
      for (const field of fields) {
        if (JSON.stringify(cached[field]) === JSON.stringify(applied[field]))
          Object.assign(restored, { [field]: current[field] });
      }
      writePatchedIssue(queryClient, restored);
    };
  }

  queryClient.setQueryData(
    issueQuery(applied.key).queryKey,
    (existing: Issue | undefined) => {
      if (!existing) return undefined;
      return existing.revision > applied.revision ? existing : applied;
    }
  );

  const anchors: {
    queryKey: QueryKey;
    anchor: IssuePositionAnchor;
    placedRank: number | undefined;
  }[] = [];

  for (const [queryKey, data] of queryClient.getQueriesData<IssuePages>({
    queryKey: orpc.issues.list.key(),
  })) {
    if (!data) continue;
    if (!isRoomListQuery(queryKey, current.roomId)) {
      queryClient.setQueryData<IssuePages>(
        queryKey,
        replaceInPages(data, applied)
      );
      continue;
    }
    const flat = data.pages.flatMap((page) => page.issues);
    const anchor = capturePositionAnchor(flat, id);
    if (!anchor) continue;
    const { issues: nextFlat, placed } = repositionIssue(
      flat,
      applied,
      patch.position
    );
    anchors.push({ queryKey, anchor, placedRank: placed.rank });
    queryClient.setQueryData<IssuePages>(queryKey, {
      ...data,
      pages: repackIssuePages(data.pages, nextFlat),
    });
  }

  return () => {
    const restoreFields = (cached: Issue) => {
      const restored = { ...cached };
      for (const field of fields) {
        if (JSON.stringify(cached[field]) === JSON.stringify(applied[field]))
          Object.assign(restored, { [field]: current[field] });
      }
      return restored;
    };

    queryClient.setQueryData(
      issueQuery(current.key).queryKey,
      (existing: Issue | undefined) => {
        if (!existing || existing.id !== id) return existing;
        return restoreFields(existing);
      }
    );

    const anchoredKeys = new Set(anchors.map((each) => each.queryKey));
    for (const [queryKey, data] of queryClient.getQueriesData<IssuePages>({
      queryKey: orpc.issues.list.key(),
    })) {
      if (!data || anchoredKeys.has(queryKey)) continue;
      const flat = data.pages.flatMap((page) => page.issues);
      const cached = flat.find((each) => each.id === id);
      if (!cached) continue;
      queryClient.setQueryData<IssuePages>(
        queryKey,
        replaceInPages(data, restoreFields(cached))
      );
    }

    for (const { queryKey, anchor, placedRank } of anchors) {
      const data = queryClient.getQueryData<IssuePages>(queryKey);
      if (!data) continue;
      const flat = data.pages.flatMap((page) => page.issues);
      const cached = flat.find((each) => each.id === id);
      if (!cached) continue;
      const restored = restoreFields(cached);
      if (cached.revision !== current.revision || cached.rank !== placedRank) {
        queryClient.setQueryData<IssuePages>(
          queryKey,
          replaceInPages(data, restored)
        );
        continue;
      }
      const nextFlat = restoreIssuePosition(flat, restored, anchor);
      queryClient.setQueryData<IssuePages>(queryKey, {
        ...data,
        pages: repackIssuePages(data.pages, nextFlat),
      });
    }
  };
}

/**
 * Refetches every issue list, detail and history on screen, and the profiles that list them. Used when the channel's
 * live stream reports a changed card.
 */
export const invalidateIssues = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.issues.key() }),
    invalidateProfiles(queryClient),
  ]);
