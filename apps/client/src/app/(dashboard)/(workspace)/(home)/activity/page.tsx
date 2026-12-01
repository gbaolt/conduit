import { Suspense } from 'react';

import {
  FeedList,
  FeedListSkeleton,
} from '@/features/feed/components/feed-list';
import { loadFeedParams } from '@/features/feed/lib/feed-params';
import { Prefetch } from '@/lib/query/hydration';
import { feedQuery } from '@/services/feed/queries';

export default function ActivityPage({ searchParams }: PageProps<'/activity'>) {
  return (
    <Suspense fallback={<FeedListSkeleton />}>
      <Prefetch
        load={async (client) => {
          const { show, unread, q } = await loadFeedParams(searchParams);
          await client.prefetchInfiniteQuery(
            feedQuery({ filter: unread ? 'unread' : 'all', sources: show, q })
          );
        }}
      >
        <FeedList />
      </Prefetch>
    </Suspense>
  );
}
