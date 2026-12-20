import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { vi } from 'vitest';

import { IssuesTab } from '../issues-tab';
import { settle } from './fixtures';

export async function renderTab(search = '') {
  const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter searchParams={search} onUrlUpdate={onUrlUpdate}>
        <IssuesTab roomId="room-1" />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  await settle();
  return { ...view, client, onUrlUpdate };
}
