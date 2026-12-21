import { debounce, parseAsString, useQueryStates } from 'nuqs';

import { useDebouncedValue } from '@/hooks/use-debounced-value';

import {
  type IssueFilterKey,
  issueFilterParams,
  type IssueFilters,
  toListFilters,
} from '../issues-tab/use-issue-filters';

export const WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS = 250;

// `view` stays out: the page keeps its own `?view=` for the tabs.
const { status, priority, assignee, label, due } = issueFilterParams;
const workspaceIssueFilterParams = {
  status,
  priority,
  assignee,
  label,
  due,
  q: parseAsString.withDefault(''),
};

const FILTER_KEYS = [
  'status',
  'priority',
  'assignee',
  'label',
  'due',
] as const satisfies readonly IssueFilterKey[];

const noFilters = Object.fromEntries(
  FILTER_KEYS.map((key) => [key, null])
) as Record<IssueFilterKey, null>;

/** The Issues page's filters and search, kept in the URL next to `?view=` without touching it. */
export function useWorkspaceIssueFilters() {
  const [{ q: query, ...values }, setParams] = useQueryStates(
    workspaceIssueFilterParams
  );
  const typed = query.trim();
  const settled = useDebouncedValue(typed, WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS);
  // A cleared search applies at once; only typing waits for the debounce.
  const search = typed && settled;
  const listFilters = toListFilters(values);

  return {
    values,
    query,
    setQuery: (next: string) =>
      void setParams(
        { q: next || null },
        next
          ? {
              limitUrlUpdates: debounce(WORKSPACE_ISSUES_SEARCH_DEBOUNCE_MS),
            }
          : undefined
      ),
    filters: search ? { ...listFilters, query: search } : listFilters,
    active: FILTER_KEYS.some((key) => values[key] !== null),
    hasQuery: typed !== '',
    setFilter: <K extends IssueFilterKey>(
      key: K,
      value: IssueFilters['values'][K]
    ) => void setParams({ [key]: value }),
    clear: () => void setParams(noFilters),
    clearAll: () => void setParams({ ...noFilters, q: null }),
  };
}

export type WorkspaceIssueFilters = ReturnType<typeof useWorkspaceIssueFilters>;
