'use client';

import { useInfiniteQuery } from '@tanstack/react-query';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import {
  IssueFilterChips,
  type IssueFilterLabel,
  IssueFilterMenu,
} from '../issue-filters';
import type { IssueFilters } from './use-issue-filters';
import { useIssueMembers } from './use-issue-member';

/** The channel's labels with ids, from the unfiltered list so a filter never hides the other choices. */
function useRoomLabels(roomId: string) {
  const { data } = useInfiniteQuery(roomIssuesQuery(roomId));
  const labels = new Map<string, IssueFilterLabel>();
  for (const issue of flattenIssues(data))
    for (const label of issue.labels)
      if (!labels.has(label.id)) labels.set(label.id, label);
  return [...labels.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Filter menu for a channel's Issues tab. */
export function IssuesTabFilterMenu({
  roomId,
  filters,
}: {
  roomId: string;
  filters: IssueFilters;
}) {
  const members = useIssueMembers(roomId) ?? [];
  const labels = useRoomLabels(roomId);
  return (
    <IssueFilterMenu members={members} labels={labels} filters={filters} />
  );
}

/** Active filter chips for a channel's Issues tab. */
export function IssuesTabFilterChips({
  roomId,
  filters,
}: {
  roomId: string;
  filters: IssueFilters;
}) {
  const members = useIssueMembers(roomId);
  const labels = useRoomLabels(roomId);
  return (
    <IssueFilterChips members={members} labels={labels} filters={filters} />
  );
}
