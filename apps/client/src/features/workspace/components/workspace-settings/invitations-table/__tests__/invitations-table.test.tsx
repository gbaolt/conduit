import type { WorkspaceInvitation } from '@conduit/contract';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { InvitationsTableContent } from '../invitations-table';
import { getInviterOptions } from '../invitations-table-columns';

const INVITATIONS: WorkspaceInvitation[] = [
  {
    id: 'inv-1',
    email: 'grace@example.com',
    role: 'admin',
    inviterName: 'Ada Lovelace',
    expiresAt: new Date(2026, 4, 20),
  },
  {
    id: 'inv-2',
    email: 'alan@example.com',
    role: 'member',
    inviterName: 'Ada Lovelace',
    expiresAt: new Date(2026, 4, 10),
  },
  {
    id: 'inv-3',
    email: 'linus@example.com',
    role: 'member',
    inviterName: 'Katherine Johnson',
    expiresAt: new Date(2026, 4, 15),
  },
  {
    id: 'inv-4',
    email: 'margaret@example.com',
    role: 'member',
    inviterName: 'Katherine Johnson',
    expiresAt: new Date(2026, 4, 5),
  },
];

function renderInvitations(searchParams = '') {
  return renderToStaticMarkup(
    <NuqsTestingAdapter searchParams={searchParams}>
      <InvitationsTableContent invitations={INVITATIONS} onRevoke={() => {}} />
    </NuqsTestingAdapter>
  );
}

function rowEmails(html: string) {
  const rowHeaders = /<th[^>]*scope="row"[^>]*>(.*?)<\/th>/gs;
  return [...html.matchAll(rowHeaders)].map(([, inner = '']) =>
    inner.replaceAll(/<[^>]+>/g, '')
  );
}

describe('getInviterOptions', () => {
  it('lists each inviter once with its count', () => {
    expect(getInviterOptions(INVITATIONS)).toEqual([
      { label: 'Ada Lovelace', value: 'Ada Lovelace', count: 2 },
      { label: 'Katherine Johnson', value: 'Katherine Johnson', count: 2 },
    ]);
  });
});

describe('InvitationsTableContent', () => {
  it('sorts by expiresAt ascending by default', () => {
    const html = renderInvitations();

    expect(rowEmails(html)).toEqual([
      'margaret@example.com',
      'alan@example.com',
      'linus@example.com',
      'grace@example.com',
    ]);
  });

  it('filters rows by role from the URL', () => {
    const html = renderInvitations('?role=admin');

    expect(rowEmails(html)).toEqual(['grace@example.com']);
  });

  it('filters rows by inviterName from the URL', () => {
    const html = renderInvitations('?inviterName=Ada+Lovelace');

    expect(rowEmails(html)).toEqual(['alan@example.com', 'grace@example.com']);
  });

  it('keeps only rows inside an expiresAt range filter', () => {
    const html = renderInvitations('?expiresAt=between.2026-05-09,2026-05-16');

    expect(rowEmails(html)).toEqual(['alan@example.com', 'linus@example.com']);
  });

  it('searches email only', () => {
    expect(rowEmails(renderInvitations('?search=linus'))).toEqual([
      'linus@example.com',
    ]);
    expect(rowEmails(renderInvitations('?search=Katherine'))).toEqual([]);
  });

  it('renders the filtered empty state when no invitations match', () => {
    const html = renderInvitations('?role=admin&inviterName=Katherine+Johnson');

    expect(rowEmails(html)).toEqual([]);
    expect(html).toContain('No matching invitations');
    expect(html).toContain('Clear filters');
  });
});
