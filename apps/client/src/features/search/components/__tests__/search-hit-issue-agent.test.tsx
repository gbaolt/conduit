// @vitest-environment jsdom
import type { IssueHit } from '@conduit/contract';
import { cleanup, render, screen } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { SearchHitIssue } from '../search-hit';

const visited = vi.hoisted(() => vi.fn());
vi.mock('next/link', () => ({
  default: ({ href, ...props }: ComponentProps<'a'> & { href: string }) => (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        props.onClick?.(event);
        event.preventDefault();
        visited(href);
      }}
    />
  ),
}));
vi.mock('@/services/dms/hooks', () => ({ useOpenDm: () => ({}) }));

afterEach(cleanup);

const hit = (key: string, title: string, assignee: IssueHit['assignee']) =>
  ({
    id: key,
    key,
    title,
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    room: { id: 'r1', name: 'eng', kind: 'channel' },
    assignee,
    updatedAt: new Date(0),
  }) satisfies IssueHit;

it('lets an agent tell issue hits apart and open one in its channel', async () => {
  const agent = createAgent();
  render(
    <>
      <SearchHitIssue
        issue={hit('ENG-42', 'Ship invites', {
          id: 'u1',
          name: 'Linh',
          image: null,
        })}
      />
      <SearchHitIssue issue={hit('ENG-7', 'Fix login', null)} />
    </>
  );

  expect(screen.getByText(', assigned to Linh', { exact: false })).toBeTruthy();
  expect(screen.getByText('#eng, unassigned')).toBeTruthy();
  expect(screen.getAllByText('In progress')).toHaveLength(2);

  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label);
  expect(labels).toHaveLength(2);
  expect(new Set(labels).size).toBe(2);
  expect(labels).toEqual(['Open ENG-42 Ship invites', 'Open ENG-7 Fix login']);

  const result = await agent.act({
    steps: [{ ref: 'Open ENG-7', action: 'click' }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(visited).toHaveBeenCalledWith('/channels/r1?tab=issues&issue=ENG-7');
});
