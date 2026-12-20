// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { expect, it, vi } from 'vitest';

import { SearchResults } from '../search-results';

const { response } = vi.hoisted(() => ({
  response: vi.fn(),
}));

vi.mock('@/services/search/queries', () => ({
  SEARCH_LIMIT: 50,
  searchQuery: (q: string) => ({
    queryKey: ['search', q],
    queryFn: response,
    staleTime: 0,
  }),
}));
vi.mock('@/services/search/hooks', () => ({ useLiveIssueHits: () => null }));
vi.mock('@/features/ask/context/ask-provider', () => ({
  useAsk: () => ({ available: false }),
}));
vi.mock('@/features/messages/hooks/use-authors', () => ({
  useAuthors: () => ({ names: {} }),
}));
vi.mock('@/features/files/components/files-list', () => ({
  FilesTable: () => null,
}));
vi.mock('@/services/auth/queries', () => ({
  sessionQuery: { queryKey: ['session'], enabled: false },
}));
vi.mock('../search-hit', () => ({
  SearchHitIssue: ({ issue }: { issue: { title: string } }) => (
    <span>{issue.title}</span>
  ),
}));

it('hides cached issue titles and counts until the access check finishes', async () => {
  let finish!: (result: unknown) => void;
  response.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const client = new QueryClient();
  const empty = {
    messages: [],
    files: [],
    people: [],
    channels: [],
    issues: [],
  };
  client.setQueryData(['search', 'ENG-4'], {
    ...empty,
    issues: [{ id: '4', title: 'Private title' }],
  });
  const view = render(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter searchParams="?q=ENG-4&tab=issues">
        <SearchResults />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
  expect(client.isFetching()).toBe(1);
  expect(screen.queryByText('Private title')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Issues' }).textContent).toBe(
    'Issues'
  );
  finish(empty);
  await screen.findByText('No issues found');
  expect(screen.getByRole('tab', { name: /^Issues\s*0$/ })).toBeTruthy();
  view.unmount();
});
