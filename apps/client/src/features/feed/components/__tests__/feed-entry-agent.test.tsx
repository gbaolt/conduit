// @vitest-environment jsdom
import type { FeedEntry as FeedEntryData } from '@conduit/contract';
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { FeedEntry } from '../feed-entry';

const markRead = vi.hoisted(() => vi.fn());
vi.mock('@/services/feed/hooks', () => ({
  useMarkFeedRead: () => ({ mutate: markRead }),
}));
vi.mock('@/components/user-avatar', () => ({ UserAvatar: () => null }));
vi.mock('next/link', () => ({
  default: ({ href, ...props }: ComponentProps<'a'> & { href: string }) => (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        props.onClick?.(event);
        event.preventDefault();
      }}
    />
  ),
}));

afterEach(cleanup);

const assignment: FeedEntryData = {
  id: 'a1',
  kind: 'issue_assigned',
  room: { id: 'r1', name: 'eng', kind: 'channel' },
  actor: { id: 'u1', name: 'Linh', image: null },
  message: { id: 'card', parentId: null, body: 'ENG-42', deletedAt: null },
  issue: { id: 'i1', key: 'ENG-42', title: 'Ship invites', status: 'TODO' },
  readAt: null,
  createdAt: new Date(0),
};

it('lets an agent open an assigned issue, which marks it read', async () => {
  const agent = createAgent();
  render(
    <FeedEntry
      group={{ id: 'a1', entries: [assignment] }}
      showUrgency={false}
      selected={false}
      onSelectedChange={() => {}}
    />
  );

  const link = screen.getByRole('link', {
    name: /^Unread\. ?Linh assigned you ENG-42 in #eng$/,
  });
  expect(link.getAttribute('href')).toBe(
    '/channels/r1?tab=issues&issue=ENG-42'
  );
  expect(screen.getByText('Ship invites')).toBeTruthy();
  expect(screen.getByText('Todo')).toBeTruthy();

  const entries = agent.snapshot().filter((entry) => !entry.offPage);
  const labels = entries.map((entry) => entry.label);
  for (const entry of entries) expect(entry.label).toBeTruthy();
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels).toContainEqual(
    expect.stringMatching(/Linh assigned you ENG-42 in #eng$/)
  );
  expect(labels).toContain('Select activity from Linh');

  const result = await agent.act({
    steps: [{ ref: 'assigned you ENG-42', action: 'click' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(markRead).toHaveBeenCalledWith(['a1']);
});
