// @vitest-environment jsdom

import type { WorkspaceInvitation } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { InvitationsTableContent } from '../invitations-table';
import { getInviterOptions } from '../invitations-table-columns';

const revokeMany = vi.hoisted(() =>
  vi.fn(async ({ ids }: { ids: string[] }) => ({ done: ids, skipped: [] }))
);
vi.mock('@/services/workspaces/hooks', () => ({
  useRevokeInvitations: () => useMutation({ mutationFn: revokeMany }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/settings/invitations',
}));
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

beforeAll(() => {
  window.matchMedia = vi.fn((media: string) => ({
    matches: true,
    media,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  revokeMany.mockClear();
});

function invitationsTree(searchParams = '') {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <NuqsTestingAdapter searchParams={searchParams}>
        <InvitationsTableContent
          invitations={INVITATIONS}
          onRevoke={() => {}}
        />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

function renderInvitations(searchParams = '') {
  return renderToStaticMarkup(invitationsTree(searchParams));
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
  async function selectTwo() {
    render(invitationsTree());
    fireEvent.click(
      screen.getAllByRole('checkbox', { name: 'Select row' })[0]!
    );
    fireEvent.click(
      screen.getAllByRole('checkbox', { name: 'Select row' })[1]!
    );
    await screen.findByText('2 selected');
  }
  it('cancels without a request and keeps the selection', async () => {
    await selectTwo();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke selected' }));
    await screen.findByRole('alertdialog', { name: 'Revoke 2 invitations?' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(revokeMany).not.toHaveBeenCalled();
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row', checked: true })
    ).toHaveLength(2);
  });
  it('clears the selection on Escape', async () => {
    await selectTwo();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(
      screen.queryAllByRole('checkbox', { name: 'Select row', checked: true })
    ).toHaveLength(0);
    expect(revokeMany).not.toHaveBeenCalled();
  });
  it('confirms one batch and clears the selection', async () => {
    await selectTwo();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke selected' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Revoke invitations' })
    );
    await waitFor(() =>
      expect(revokeMany).toHaveBeenCalledExactlyOnceWith(
        { ids: ['inv-4', 'inv-2'] },
        expect.anything()
      )
    );
    await waitFor(() =>
      expect(
        screen.queryAllByRole('checkbox', { name: 'Select row', checked: true })
      ).toHaveLength(0)
    );
  });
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
