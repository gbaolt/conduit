'use client';

import { useInfiniteQuery } from '@tanstack/react-query';

import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { useIssueMembers } from '../../hooks/use-issue-member';
import {
  type IssueFilterControls,
  uniqueLabels,
} from '../../lib/issue-filters';
import { IssueFilterChips, IssueFilterMenu } from '../issue-filters';

/** The channel's labels with ids, from the unfiltered list so a filter never hides the other choices. */
function useRoomLabels(roomId: string) {
  const { data } = useInfiniteQuery(roomIssuesQuery(roomId));
  return uniqueLabels(flattenIssues(data));
}

/** Filter menu for a channel's Issues tab. */
export function IssuesTabFilterMenu({
  roomId,
  filters,
}: {
  roomId: string;
  filters: IssueFilterControls;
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
  filters: IssueFilterControls;
}) {
  const members = useIssueMembers(roomId);
  const labels = useRoomLabels(roomId);
  return (
    <IssueFilterChips members={members} labels={labels} filters={filters} />
  );
}
