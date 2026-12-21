// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import {
  REMOUNT_GRACE_MS,
  resetIssueFilingStore,
} from '@/features/issues/components/dialogs/issue-filing-store';

import { MentionNames } from '../../../context/mention-names';
import { MessageActions } from '../message-actions';

const rooms = vi.hoisted(
  () =>
    ({
      channel: { kind: 'channel', name: 'engineering' },
      dm: { kind: 'dm', name: '' },
    }) as Record<string, { kind: 'channel' | 'dm'; name: string }>
);

vi.mock('@/services/messages/hooks', () => ({
  useDeleteMessage: () => ({ mutate: vi.fn(), isPending: false }),
  useSavedMessage: () => ({ saved: false, toggle: vi.fn() }),
  useTogglePin: () => vi.fn(),
  useToggleReaction: () => vi.fn(),
}));
vi.mock('../../../hooks/use-quick-reactions', () => ({
  useQuickReactions: () => ({ reactions: [], replace: vi.fn() }),
}));
vi.mock('@/services/rooms/queries', () => ({
  roomQuery: (roomId: string) => ({
    queryKey: ['room', roomId],
    queryFn: async () => rooms[roomId],
  }),
}));
vi.mock('@/features/issues/components/dialogs/issue-composer-dialog', () => ({
  IssueComposerDialog: ({
    open,
    source,
  }: {
    open: boolean;
    source: Record<string, unknown>;
  }) =>
    open && (
      <div role="dialog" aria-label="New issue">
        {JSON.stringify(source)}
      </div>
    ),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});
afterEach(() => {
  cleanup();
  resetIssueFilingStore();
});

const message = (patch: Record<string, unknown> = {}) => ({
  id: 'message-1',
  roomId: 'channel',
  parentId: null,
  body: 'Login fails on Safari\nSteps: open the app',
  reactions: {},
  pinnedAt: null,
  issueId: null,
  ...patch,
});

function renderActions(
  props: Record<string, unknown> = {},
  names: ReadonlyMap<string, string> = new Map()
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MentionNames value={names}>
        <MessageActions
          message={message(props)}
          viewerId="me"
          canPost
          canEdit={false}
          canDelete={false}
          canReplyInThread={false}
          onEdit={vi.fn()}
        />
      </MentionNames>
    </QueryClientProvider>
  );
}

async function openMenu() {
  // The room loads first; Copy link shows once it has.
  screen.getByRole('button', { name: 'More actions' }).click();
  await screen.findByRole('menuitem', { name: 'Copy link' });
}

it.each([
  ['a channel message', {}],
  ['a DM message', { roomId: 'dm' }],
  ['a thread reply', { parentId: 'root-1' }],
])('offers Create issue on %s', async (_, props) => {
  renderActions(props);
  await openMenu();

  expect(screen.getByRole('menuitem', { name: 'Create issue' })).toBeTruthy();
});

it('hides Create issue on an issue card', async () => {
  renderActions({ issueId: 'issue-1' });
  await openMenu();

  expect(screen.queryByRole('menuitem', { name: 'Create issue' })).toBeNull();
});

it('opens the composer with the message as its source', async () => {
  renderActions({ roomId: 'dm' });
  await openMenu();
  screen.getByRole('menuitem', { name: 'Create issue' }).click();

  const dialog = await screen.findByRole('dialog', { name: 'New issue' });
  expect(JSON.parse(dialog.textContent ?? '')).toEqual({
    messageId: 'message-1',
    roomId: 'dm',
    roomKind: 'dm',
    roomName: '',
    initialTitle: 'Login fails on Safari Steps: open the app',
    initialDescription: 'Login fails on Safari\nSteps: open the app',
  });
});

it('keeps markdown lines and lists in description while resolving mentions', async () => {
  renderActions(
    { body: 'Ping <@u1>\n\n- step one\n- step two' },
    new Map([['u1', 'Ada']])
  );
  await openMenu();
  screen.getByRole('menuitem', { name: 'Create issue' }).click();

  const dialog = await screen.findByRole('dialog', { name: 'New issue' });
  const source = JSON.parse(dialog.textContent ?? '') as {
    initialTitle: string;
    initialDescription: string;
  };
  expect(source.initialDescription).toBe('Ping @Ada\n\n- step one\n- step two');
  expect(source.initialTitle).toBe('Ping @Ada step one step two');
});

it('truncates title at 256 UTF-16 units without leaving a lone surrogate', async () => {
  const body = `${'a'.repeat(255)}😀rest`;
  renderActions({ body });
  await openMenu();
  screen.getByRole('menuitem', { name: 'Create issue' }).click();

  const dialog = await screen.findByRole('dialog', { name: 'New issue' });
  const source = JSON.parse(dialog.textContent ?? '') as {
    initialTitle: string;
  };
  expect(source.initialTitle).toBe('a'.repeat(255));
  expect(source.initialTitle.length).toBeLessThanOrEqual(256);
  expect(/[\uD800-\uDFFF]/.test(source.initialTitle)).toBe(false);
});

it('keeps the Create issue dialog open when a thread reply row remounts across a layout switch', async () => {
  renderActions({ id: 'reply-99', parentId: 'root-1' });
  await openMenu();
  screen.getByRole('menuitem', { name: 'Create issue' }).click();
  expect(await screen.findByRole('dialog', { name: 'New issue' })).toBeTruthy();

  cleanup();
  renderActions({ id: 'reply-99', parentId: 'root-1' });
  expect(await screen.findByRole('dialog', { name: 'New issue' })).toBeTruthy();
});

async function openFilingThenUnmountFor(ms: number) {
  renderActions({ id: 'reply-7', parentId: 'root-1' });
  await openMenu();
  screen.getByRole('menuitem', { name: 'Create issue' }).click();
  expect(await screen.findByRole('dialog', { name: 'New issue' })).toBeTruthy();
  vi.useFakeTimers();
  try {
    cleanup();
    vi.advanceTimersByTime(ms);
  } finally {
    vi.useRealTimers();
  }
  renderActions({ id: 'reply-7', parentId: 'root-1' });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

it('reopens the Create issue dialog when the reply row comes back within the grace period', async () => {
  await openFilingThenUnmountFor(REMOUNT_GRACE_MS - 1);
  expect(screen.getByRole('dialog', { name: 'New issue' })).toBeTruthy();
});

it('drops the Create issue dialog once the reply row has been gone for the grace period', async () => {
  await openFilingThenUnmountFor(REMOUNT_GRACE_MS);
  expect(screen.queryByRole('dialog', { name: 'New issue' })).toBeNull();
  // The row itself is back, so the dialog's absence is not just a missing render.
  expect(screen.getByRole('button', { name: /more actions/i })).toBeTruthy();
});
