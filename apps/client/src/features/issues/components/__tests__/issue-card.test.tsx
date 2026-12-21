// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { afterEach, expect, it, vi } from 'vitest';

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

it('shows the current title, status and assignee, and opens the issue in the Issues tab', async () => {
  const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
  const agent = createAgent();
  render(
    <NuqsTestingAdapter onUrlUpdate={onUrlUpdate}>
      <IssueCard roomId="r1" card={card} />
    </NuqsTestingAdapter>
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
    </NuqsTestingAdapter>
  );

  expect(
    screen.getByRole('link', { name: 'Open ENG-42' }).getAttribute('href')
  ).toBe('/channels/r1?tab=issues&issue=ENG-42');
  expect(screen.getByText('Unassigned')).toBeTruthy();
});
