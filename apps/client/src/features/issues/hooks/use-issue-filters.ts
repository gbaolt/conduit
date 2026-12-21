'use client';

import { parseAsStringLiteral, useQueryStates } from 'nuqs';

import {
  issueFilterControls,
  issueFilterParams,
  toListFilters,
} from '../lib/issue-filters';

export const ISSUE_VIEWS = ['list', 'board'] as const;
export type IssueView = (typeof ISSUE_VIEWS)[number];

const issuesTabParams = {
  view: parseAsStringLiteral(ISSUE_VIEWS).withDefault('list'),
  ...issueFilterParams,
};

/** The Issues tab's view and filters, kept in the URL so a link reopens the same slice. */
export function useIssueFilters() {
  const [{ view, ...values }, setParams] = useQueryStates(issuesTabParams);

  return {
    ...issueFilterControls(values, setParams),
    view,
    setView: (next: IssueView) =>
      void setParams({ view: next === 'list' ? null : next }),
    listFilters: toListFilters(values),
  };
}

export type IssueFilters = ReturnType<typeof useIssueFilters>;
