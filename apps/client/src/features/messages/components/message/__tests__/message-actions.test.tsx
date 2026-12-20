// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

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
afterEach(cleanup);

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

function renderActions(props: Record<string, unknown> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MessageActions
        message={message(props)}
        viewerId="me"
        canPost
        canEdit={false}
        canDelete={false}
        canReplyInThread={false}
        onEdit={vi.fn()}
      />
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
    initialDescription: 'Login fails on Safari Steps: open the app',
  });
});
