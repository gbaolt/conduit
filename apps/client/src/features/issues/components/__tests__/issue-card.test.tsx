// @vitest-environment jsdom
import type { WorkspaceMember } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { membersQuery } from '@/services/workspaces/queries';

import { IssueCard } from '../issue-card';

const pathname = vi.hoisted(() => ({ current: '/channels/r1' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));

afterEach(cleanup);

const card = {
  key: 'ENG-42',
  title: 'Ship the invite flow',
  status: 'DONE' as const,
  assignee: 'Maya Chen',
};

function wrapper(members: Partial<WorkspaceMember>[] = []) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(membersQuery.queryKey, members as WorkspaceMember[]);
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

it('shows the current title, status and assignee, and opens the issue in the Issues tab', async () => {
  const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
  const agent = createAgent();
  render(
    <NuqsTestingAdapter onUrlUpdate={onUrlUpdate}>
      <IssueCard roomId="r1" card={card} />
    </NuqsTestingAdapter>,
    { wrapper: wrapper() }
  );

  const group = screen.getByRole('group', {
    name: 'Issue ENG-42: Ship the invite flow',
  });
  expect(group.textContent).toContain('Done');
  expect(group.textContent).toContain('Maya Chen');

  const result = await agent.act({
    steps: [{ ref: 'Open ENG-42', action: 'press' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams;
  expect(params.get('tab')).toBe('issues');
  expect(params.get('issue')).toBe('ENG-42');
});

it('links to the channel from any other page, and reads no assignee as Unassigned', () => {
  pathname.current = '/threads';
  render(
    <NuqsTestingAdapter>
      <IssueCard roomId="r1" card={{ ...card, assignee: null }} />
    </NuqsTestingAdapter>,
    { wrapper: wrapper() }
  );

  expect(
    screen.getByRole('link', { name: 'Open ENG-42' }).getAttribute('href')
  ).toBe('/channels/r1?tab=issues&issue=ENG-42');
  expect(screen.getByText('Unassigned')).toBeTruthy();
});

it("shows the assignee's picture by id even when two members share a name", () => {
  const members = [
    { userId: 'u1', name: 'Maya Chen', image: '/maya-one.png' },
    {
      userId: 'u2',
      name: 'Maya Chen',
      image: '/maya-two.png',
      status: 'deactivated' as const,
    },
  ];

  const { unmount } = render(
    <NuqsTestingAdapter>
      <IssueCard roomId="r1" card={card} assigneeId="u1" />
    </NuqsTestingAdapter>,
    { wrapper: wrapper(members) }
  );
  expect(
    screen.getByRole('img', { name: 'User avatar' }).getAttribute('src')
  ).toContain('maya-one.png');
  unmount();

  render(
    <NuqsTestingAdapter>
      <IssueCard roomId="r1" card={card} />
    </NuqsTestingAdapter>,
    { wrapper: wrapper(members) }
  );
  expect(screen.queryByRole('img', { name: 'User avatar' })).toBeNull();
  expect(screen.getByText('M')).toBeTruthy();
});
