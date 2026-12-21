import { debounce, parseAsString, useQueryStates } from 'nuqs';

import { useDebouncedValue } from '@/hooks/use-debounced-value';

import {
  issueFilterControls,
  issueFilterParams,
  toListFilters,
} from '../../lib/issue-filters';

export const WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS = 250;
// Matches the 200-character max on ListIssuesInputSchema.filters.query.
const MAX_ISSUE_QUERY_LENGTH = 200;

// `view` stays out: the page keeps its own `?view=` for the tabs.
const workspaceIssueFilterParams = {
  ...issueFilterParams,
  q: parseAsString.withDefault(''),
};

/** The Issues page's filters and search, kept in the URL next to `?view=` without touching it. */
export function useWorkspaceIssueFilters() {
  const [{ q: query, ...values }, setParams] = useQueryStates(
    workspaceIssueFilterParams
  );
  const controls = issueFilterControls(values, setParams);
  const typed = query.trim().slice(0, MAX_ISSUE_QUERY_LENGTH);
  const settled = useDebouncedValue(typed, WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS);
  // A cleared search applies at once; only typing waits for the debounce.
  const search = typed && settled;
  const listFilters = toListFilters(values);

  return {
    ...controls,
    query,
    hasQuery: typed !== '',
    setQuery: (next: string) =>
      void setParams(
        { q: next || null },
        next
          ? { limitUrlUpdates: debounce(WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS) }
          : undefined
      ),
    listFilters: search ? { ...listFilters, query: search } : listFilters,
    clearAll: () => {
      controls.clear();
      void setParams({ q: null });
    },
  };
}

export type WorkspaceIssueFilters = ReturnType<typeof useWorkspaceIssueFilters>;
