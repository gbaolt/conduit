import type {
  Issue,
  ListIssuesInput,
  UpdateIssueInput,
} from '@conduit/contract';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { orpc } from '@/lib/orpc';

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

/** The loaded issues of every page, in the server's order. */
export const flattenIssues = (data: IssuePages | undefined) =>
  data?.pages.flatMap((page) => page.issues) ?? [];

/** Swaps a newer copy of an issue into every cache that holds it. An older revision never replaces a newer one. */
export function storeIssue(queryClient: QueryClient, issue: Issue) {
  queryClient.setQueryData(
    issueQuery(issue.key).queryKey,
    (current: Issue | undefined) =>
      current && current.revision > issue.revision ? current : issue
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

/** The issue with a pending patch applied. A new label has no id yet, so its name stands in until the server answers. */
export function applyIssuePatch(
  issue: Issue,
  { labels, ...fields }: UpdateIssueInput['patch']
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
 * only the fields this patch set, and only while they still hold its values, so a later edit survives.
 */
export function patchCachedIssue(
  queryClient: QueryClient,
  id: string,
  patch: UpdateIssueInput['patch']
) {
  const current = findCachedIssue(queryClient, id);
  if (!current) return () => {};
  const applied = applyIssuePatch(current, patch);
  const fields = Object.keys(patch) as (keyof Issue)[];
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

/** Refetches every issue list, detail and history on screen. Used when the channel's live stream reports a changed card. */
export const invalidateIssues = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: orpc.issues.key() });
