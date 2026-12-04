import type {
  SessionOutput,
  WorkspaceMember,
  WorkspaceRole,
} from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { sessionQuery } from '@/services/auth/queries';
import { membersQuery } from '@/services/workspaces/queries';

import { MembersTable, MembersView } from '../members-table';

vi.mock('../../member-actions', () => ({
  MemberActions: () => <span data-testid="member-actions" />,
}));

vi.mock('../../invite-people-button', () => ({
  InvitePeopleButton: () => <span />,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/settings/members',
}));

function member(
  overrides: Pick<WorkspaceMember, 'name' | 'email' | 'role'> & {
    joinedAt: string;
  }
): WorkspaceMember {
  return {
    memberId: `member-${overrides.email}`,
    userId: `user-${overrides.email}`,
    image: null,
    status: 'active',
    ...overrides,
    joinedAt: new Date(overrides.joinedAt),
  };
}

const members: WorkspaceMember[] = [
  member({
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    role: 'owner',
    joinedAt: '2026-03-01',
  }),
  member({
    name: 'Grace Hopper',
    email: 'grace@example.com',
    role: 'admin',
    joinedAt: '2026-01-15',
  }),
  member({
    name: 'Linus Torvalds',
    email: 'linus@example.com',
    role: 'member',
    joinedAt: '2026-05-20',
  }),
  member({
    name: 'Margaret Hamilton',
    email: 'margaret@berlin.dev',
    role: 'admin',
    joinedAt: '2026-02-10',
  }),
  member({
    name: 'Alan Turing',
    email: 'alan@example.com',
    role: 'member',
    joinedAt: '2026-04-05',
  }),
];

function renderMembers(
  searchParams = '',
  viewer: { email: string; role: WorkspaceRole } = {
    email: 'ada@example.com',
    role: 'owner',
  }
) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <NuqsTestingAdapter searchParams={searchParams}>
        <MembersTable
          members={members}
          viewerId={`user-${viewer.email}`}
          viewerRole={viewer.role}
        />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

function selectableNamesIn(html: string) {
  return [...html.matchAll(/<tr\b.*?<\/tr>/gs)]
    .map(([row]) => row)
    .filter((row) => row.includes('aria-label="Select row"'))
    .map((row) => members.find((m) => row.includes(m.email))?.name ?? '');
}

function namesIn(html: string) {
  return [...html.matchAll(/<th\b[^>]*scope="row"[^>]*>(.*?)<\/th>/gs)].map(
    ([, inner = '']) => members.find((m) => inner.includes(m.email))?.name ?? ''
  );
}

describe('MembersTable', () => {
  it('sorts by member name by default and marks the viewer', () => {
    const html = renderMembers();

    expect(namesIn(html)).toEqual([
      'Ada Lovelace',
      'Alan Turing',
      'Grace Hopper',
      'Linus Torvalds',
      'Margaret Hamilton',
    ]);
    expect(html).toContain(' (you)');
  });

  it('shows only admins for ?role=admin', () => {
    expect(namesIn(renderMembers('?role=admin'))).toEqual([
      'Grace Hopper',
      'Margaret Hamilton',
    ]);
  });

  it('searches names and emails, not roles', () => {
    expect(namesIn(renderMembers('?search=lin'))).toEqual([
      'Linus Torvalds',
      'Margaret Hamilton',
    ]);
    expect(namesIn(renderMembers('?search=admin'))).toEqual([]);
  });

  it('orders rows by join date from ?sort=joinedAt', () => {
    expect(namesIn(renderMembers('?sort=joinedAt.asc'))).toEqual([
      'Grace Hopper',
      'Margaret Hamilton',
      'Ada Lovelace',
      'Alan Turing',
      'Linus Torvalds',
    ]);
    expect(namesIn(renderMembers('?sort=joinedAt.desc'))).toEqual([
      'Linus Torvalds',
      'Alan Turing',
      'Ada Lovelace',
      'Margaret Hamilton',
      'Grace Hopper',
    ]);
  });

  it('shows the filtered empty state when filters match no member', () => {
    const html = renderMembers('?status=deactivated');

    expect(namesIn(html)).toEqual([]);
    expect(html).toContain('No matching members');
    expect(html).toContain('Clear filters');
    expect(html).not.toContain('data-slot="data-table"');
  });

  it('keeps every member on one page with no pagination bar', () => {
    const html = renderMembers();

    expect(html.match(/data-testid="member-actions"/g)).toHaveLength(5);
    expect(html).not.toContain('data-slot="data-table-pagination"');
  });

  it('gives an owner viewer a checkbox on every row, self included', () => {
    const html = renderMembers();

    expect(html).toContain('aria-label="Select all"');
    expect(selectableNamesIn(html)).toEqual([
      'Ada Lovelace',
      'Alan Turing',
      'Grace Hopper',
      'Linus Torvalds',
      'Margaret Hamilton',
    ]);
  });

  it('gives an admin viewer no checkbox on the owner row', () => {
    const html = renderMembers('', {
      email: 'grace@example.com',
      role: 'admin',
    });

    expect(selectableNamesIn(html)).toEqual([
      'Alan Turing',
      'Grace Hopper',
      'Linus Torvalds',
      'Margaret Hamilton',
    ]);
  });

  it('uses loaded membership for selection before the separate role query loads', () => {
    const client = new QueryClient();
    const date = new Date('2026-01-01');
    const userId = 'user-grace@example.com';
    client.setQueryData(membersQuery.queryKey, members);
    client.setQueryData<SessionOutput>(sessionQuery.queryKey, () => ({
      user: {
        id: userId,
        name: 'Grace Hopper',
        email: 'grace@example.com',
        emailVerified: true,
        createdAt: date,
        updatedAt: date,
      },
      session: {
        id: 'test-session',
        token: 'test-token',
        userId,
        expiresAt: new Date('2027-01-01'),
        createdAt: date,
        updatedAt: date,
      },
    }));

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <NuqsTestingAdapter>
          <MembersView />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    expect(selectableNamesIn(html)).toEqual([
      'Alan Turing',
      'Grace Hopper',
      'Linus Torvalds',
      'Margaret Hamilton',
    ]);
  });
});
