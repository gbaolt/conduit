import type { Issue, UpdateIssueInput } from '@conduit/contract';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { orpc } from '@/lib/orpc';

type IssuePage = { issues: Issue[]; nextCursor: string | null };
export type IssuePages = InfiniteData<IssuePage, string | undefined>;

/** A channel's issues, newest first, a hundred to a page. */
export const roomIssuesQuery = (roomId: string) =>
  orpc.issues.list.infiniteOptions({
    input: (cursor: string | undefined) => ({
      scope: 'room' as const,
      roomId,
      cursor,
      limit: 100,
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** An issue by its key, such as `ENG-42`. An issue the viewer cannot read answers NOT_FOUND, which retrying never changes. */
export const issueQuery = (key: string) =>
  orpc.issues.get.queryOptions({ input: { key }, retry: false });

/** An issue's changes, newest first. */
export const issueHistoryQuery = (id: string) =>
  orpc.issues.history.infiniteOptions({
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

/** Shows a patch in every cached copy of the issue before the server answers. Returns the replaced data to roll back to. */
export function patchCachedIssue(
  queryClient: QueryClient,
  id: string,
  patch: UpdateIssueInput['patch']
) {
  const filter = { queryKey: orpc.issues.key() };
  const previous = queryClient.getQueriesData<Issue | IssuePages>(filter);
  queryClient.setQueriesData<Issue | IssuePages>(filter, (data) => {
    if (!data || typeof data !== 'object') return data;
    if ('pages' in data) {
      if (!data.pages.every((page) => Array.isArray(page?.issues))) return data;
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          issues: page.issues.map((each) =>
            each.id === id ? applyIssuePatch(each, patch) : each
          ),
        })),
      };
    }
    return 'id' in data && data.id === id ? applyIssuePatch(data, patch) : data;
  });
  return previous;
}

/** Refetches every issue list, detail and history on screen. Used when the channel's live stream reports a changed card. */
export const invalidateIssues = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: orpc.issues.key() });
