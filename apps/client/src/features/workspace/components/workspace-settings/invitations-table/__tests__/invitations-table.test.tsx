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
  within,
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

function invitationsTree(
  searchParams = '',
  invitations = INVITATIONS,
  onRevoke: (id: string) => void = () => {}
) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <NuqsTestingAdapter searchParams={searchParams}>
        <InvitationsTableContent
          invitations={invitations}
          onRevoke={onRevoke}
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
  it.each(['row revoke', 'refetch'])(
    'prunes a selected row removed by %s',
    async (source) => {
      const onRevoke = vi.fn();
      const view = render(invitationsTree('', INVITATIONS, onRevoke));
      const selected = screen.getByRole('row', {
        name: /margaret@example.com/,
      });
      fireEvent.click(within(selected).getByRole('checkbox'));
      if (source === 'row revoke') {
        fireEvent.click(
          within(selected).getByRole('button', { name: /Revoke invitation/ })
        );
        expect(onRevoke).toHaveBeenCalledWith('inv-4');
      }
      view.rerender(
        invitationsTree(
          '',
          INVITATIONS.filter(({ id }) => id !== 'inv-4')
        )
      );
      await waitFor(() => expect(screen.queryByText('1 selected')).toBeNull());
      expect(
        screen.queryByRole('button', { name: 'Revoke selected' })
      ).toBeNull();
      view.rerender(invitationsTree());
      expect(
        screen.queryAllByRole('checkbox', { name: 'Select row', checked: true })
      ).toHaveLength(0);
    }
  );
  it('preserves other selected rows and updates the open dialog count on refetch', async () => {
    const view = render(invitationsTree());
    for (const email of ['margaret@example.com', 'alan@example.com']) {
      fireEvent.click(
        within(screen.getByRole('row', { name: new RegExp(email) })).getByRole(
          'checkbox'
        )
      );
    }
    fireEvent.click(screen.getByRole('button', { name: 'Revoke selected' }));
    await screen.findByRole('alertdialog', { name: 'Revoke 2 invitations?' });
    view.rerender(
      invitationsTree(
        '',
        INVITATIONS.filter(({ id }) => id !== 'inv-4')
      )
    );
    await screen.findByRole('alertdialog', { name: 'Revoke 1 invitation?' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(
      within(screen.getByRole('row', { name: /alan@example.com/ }))
        .getByRole('checkbox')
        .getAttribute('aria-checked')
    ).toBe('true');
    view.rerender(invitationsTree());
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row', checked: true })
    ).toHaveLength(1);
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
