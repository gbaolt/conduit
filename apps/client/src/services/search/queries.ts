import { SEARCH_LIMIT_MAX } from '@conduit/contract';

import { orpc } from '@/lib/orpc';

export const SEARCH_LIMIT = SEARCH_LIMIT_MAX;

export const searchQuery = (text: string) =>
  orpc.search.query.queryOptions({
    input: { text, limit: SEARCH_LIMIT },
    enabled: text.trim().length > 0,
    // Results drop deleted issues and rooms the viewer lost only on a new
    // request, so a revisited query shows nothing cached while it refetches.
    staleTime: 0,
    gcTime: 0,
  });
