import type { Issue } from '@conduit/contract';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';

import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { channelsQuery } from '@/services/channels/queries';
import { flattenIssues, workspaceIssuesQuery } from '@/services/issues/queries';
import { searchQuery } from '@/services/search/queries';

export type CanvasIssueOption = Pick<
  Issue,
  'id' | 'key' | 'title' | 'status'
> & {
  /** Undefined while the channel list loads. */
  channel: string | undefined;
};

export type CanvasIssuePickerList =
  | { kind: 'loading' }
  | { kind: 'error'; retry: () => void }
  | {
      kind: 'issues';
      source: 'assigned' | 'search';
      issues: CanvasIssueOption[];
    };

const isOpenIssue = ({ status }: Issue) =>
  status !== 'DONE' && status !== 'CANCELED';

/** The viewer's open assigned issues until they type, then the readable issues that match. */
export function useCanvasIssuePicker(text: string, open: boolean) {
  const typed = text.trim();
  const debounced = useDebouncedValue(typed, 250);
  // Clearing the field needs no request, so it skips the wait.
  const query = typed && debounced;
  const searching = query !== '';

  const assigned = useInfiniteQuery({
    ...workspaceIssuesQuery('assigned'),
    enabled: open && !searching,
  });
  const channels = useQuery({ ...channelsQuery, enabled: open });
  const search = useQuery({
    ...searchQuery(query),
    enabled: open && searching,
    placeholderData: keepPreviousData,
  });

  const source = searching ? search : assigned;
  const list = ((): CanvasIssuePickerList => {
    if (source.isError)
      return { kind: 'error', retry: () => void source.refetch() };
    if (source.isPending) return { kind: 'loading' };
    if (searching)
      return {
        kind: 'issues',
        source: 'search',
        issues: (search.data?.issues ?? []).map((issue) => ({
          ...issue,
          channel: issue.room.name,
        })),
      };
    const names = new Map(channels.data?.map(({ id, name }) => [id, name]));
    return {
      kind: 'issues',
      source: 'assigned',
      issues: flattenIssues(assigned.data)
        .filter(isOpenIssue)
        .map((issue) => ({ ...issue, channel: names.get(issue.roomId) })),
    };
  })();

  return {
    list,
    /** False while the rows on screen answer an earlier query than the one typed. */
    settled: typed === query && !(searching && search.isPlaceholderData),
  };
}
