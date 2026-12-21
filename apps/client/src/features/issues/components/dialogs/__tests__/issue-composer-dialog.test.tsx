// @vitest-environment jsdom
import type { IssueFields } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  renderWithQuery,
  visibleEntries,
} from '../../issue-fields/__tests__/render';
import { IssueComposerDialog } from '../issue-composer-dialog';
import { resetIssueFilingStore } from '../issue-filing-store';
import type { IssueComposerSource } from '../use-issue-composer';

const mutate = vi.fn();
const previewMutate = vi.fn();
const toastError = vi.hoisted(() => vi.fn());
const members = [
  { userId: 'u1', name: 'Ada Lovelace', image: null },
  { userId: 'u2', name: 'Grace Hopper', image: null },
];
const mockState = vi.hoisted(() => {
  const channel = (
    patch: { id: string; name: string } & Record<string, unknown>
  ) => ({
    kind: 'channel',
    visibility: 'public',
    permissions: { post: 'everyone', reply: 'everyone' },
    isDefault: false,
    archivedAt: null,
    membership: { role: 'member' },
    issuePrefix: null as string | null,
    ...patch,
  });
  const defaultChannels = () => [
    channel({ id: 'eng', name: 'engineering', issuePrefix: 'ENG' }),
    channel({ id: 'ops', name: 'operations', issuePrefix: 'OPS' }),
    channel({ id: 'random', name: 'random' }),
    channel({
      id: 'old',
      name: 'old-project',
      issuePrefix: 'OLD',
      archivedAt: new Date(),
    }),
    channel({
      id: 'secret',
      name: 'secret',
      issuePrefix: 'SEC',
      membership: null,
    }),
  ];
  return {
    createPending: false,
    previewPending: false,
    channels: defaultChannels(),
    channelsError: false,
    channelsFetch: null as (() => Promise<unknown[]>) | null,
    reset() {
      this.createPending = false;
      this.previewPending = false;
      this.channels = defaultChannels();
      this.channelsError = false;
      this.channelsFetch = null;
    },
  };
});

vi.mock('@/services/issues/hooks', () => ({
  useCreateIssue: () => ({ mutate, isPending: mockState.createPending }),
  usePreviewIssue: () => ({
    mutate: previewMutate,
    isPending: mockState.previewPending,
  }),
}));
vi.mock('@conduit/ui/components/toast', () => ({
  toast: { error: toastError, success: vi.fn() },
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => 'member',
}));
vi.mock('@/services/channels/queries', () => ({
  channelsQuery: {
    queryKey: ['channels'],
    queryFn: async () => {
      if (mockState.channelsFetch) return mockState.channelsFetch();
      if (mockState.channelsError) throw new Error('network error');
      return mockState.channels;
    },
  },
}));
vi.mock('@/services/rooms/queries', () => ({
  roomQuery: () => ({
    queryKey: ['room'],
    queryFn: async () => ({ visibility: 'public' }),
  }),
  roomMembersQuery: () => ({
    queryKey: ['members'],
    queryFn: async () => [],
  }),
}));
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['workspace'],
    queryFn: async () =>
      members.map((member) => ({ ...member, status: 'active' })),
  },
}));
vi.mock('@/services/issues/queries', () => ({
  roomIssuesQuery: () => ({
    queryKey: ['issues'],
    queryFn: async () => ({ issues: [], nextCursor: null }),
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  }),
  flattenIssues: (data?: { pages: { issues: unknown[] }[] }) =>
    data?.pages.flatMap((page) => page.issues) ?? [],
}));

const agent = createAgent();
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));
const onOpenChange = vi.fn();

function open() {
  renderWithQuery(
    <IssueComposerDialog roomId="room-1" open onOpenChange={onOpenChange} />
  );
  return settle();
}

beforeEach(() => {
  mockState.reset();
  mutate.mockReset();
  previewMutate.mockReset();
  toastError.mockReset();
  onOpenChange.mockReset();
});
afterEach(() => {
  cleanup();
  resetIssueFilingStore();
});

test('an agent can find every control, fill them and create the issue', async () => {
  await open();

  const entries = visibleEntries(agent.snapshot());
  for (const entry of entries) {
    expect(entry.label, `${entry.component} has no name`).toBeTruthy();
  }
  const labels = entries.map((entry) => entry.label);
  for (const label of [
    'Title',
    'Description',
    'Status',
    'Priority',
    'Assignee',
    'Labels',
    'Due date',
    'Create issue',
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const filled = await agent.act({
    steps: [
      { ref: 'Title', action: 'setValue', args: ['Fix login'] },
      { ref: 'Status', action: 'setValue', args: ['In progress'] },
      { ref: 'Priority', action: 'setValue', args: ['High'] },
    ],
  });
  expect(filled.ok, filled.error?.message).toBe(true);

  const pressed = await agent.act({
    steps: [{ ref: 'Create issue', action: 'press' }],
  });
  expect(pressed.ok, pressed.error?.message).toBe(true);
  expect(mutate).toHaveBeenCalledTimes(1);
  const [input] = mutate.mock.calls[0]!;
  expect(input).toMatchObject({
    roomId: 'room-1',
    requestKey: expect.any(String),
    fields: { title: 'Fix login', status: 'IN_PROGRESS', priority: 'HIGH' },
  });
});

test('a second submit after an error reuses the request key', async () => {
  await open();
  await agent.act({
    steps: [{ ref: 'Title', action: 'setValue', args: ['Fix login'] }],
  });
  const submit = { steps: [{ ref: 'Create issue', action: 'press' }] };
  await agent.act(submit);
  await agent.act(submit);

  expect(mutate).toHaveBeenCalledTimes(2);
  expect(mutate.mock.calls[1]![0].requestKey).toBe(
    mutate.mock.calls[0]![0].requestKey
  );
});

test('a changed draft sends a new request key', async () => {
  await open();
  await setValue('Title', 'Fix login');
  await press('Create issue');

  await setValue('Title', 'Fix login on Safari');
  await press('Create issue');

  expect(mutate).toHaveBeenCalledTimes(2);
  expect(mutate.mock.calls[1]![0].requestKey).not.toBe(
    mutate.mock.calls[0]![0].requestKey
  );
});

test('a dialog started from a board column creates the issue in that status', async () => {
  renderWithQuery(
    <IssueComposerDialog
      roomId="room-1"
      status="DONE"
      open
      onOpenChange={onOpenChange}
    />
  );
  await settle();

  const pressed = await agent.act({
    steps: [
      { ref: 'Title', action: 'setValue', args: ['Ship it'] },
      { ref: 'Create issue', action: 'press' },
    ],
  });
  expect(pressed.ok, pressed.error?.message).toBe(true);
  expect(mutate.mock.calls[0]![0]).toMatchObject({
    fields: { title: 'Ship it', status: 'DONE' },
  });
});

test('an empty title shows the error and does not create', async () => {
  await open();
  await agent.act({ steps: [{ ref: 'Create issue', action: 'press' }] });

  expect(
    await screen.findByText('Add a title.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeTruthy();
  expect(mutate).not.toHaveBeenCalled();
});

test('Cancel closes without creating', async () => {
  await open();
  await agent.act({
    steps: [{ ref: 'Title', action: 'setValue', args: ['Draft'] }],
  });
  await agent.act({ steps: [{ ref: 'Cancel', action: 'press' }] });

  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(mutate).not.toHaveBeenCalled();
});

const dmSource: IssueComposerSource = {
  messageId: 'message-1',
  roomId: 'dm-1',
  roomKind: 'dm',
  roomName: '',
  initialTitle: 'Login fails on Safari',
  initialDescription: 'Login fails on Safari since the update',
};
const channelSource: IssueComposerSource = {
  ...dmSource,
  roomId: 'eng',
  roomKind: 'channel',
  roomName: 'engineering',
};
const randomChannelSource: IssueComposerSource = {
  ...dmSource,
  roomId: 'random',
  roomKind: 'channel',
  roomName: 'random',
};
const archivedChannelSource: IssueComposerSource = {
  ...dmSource,
  roomId: 'old',
  roomKind: 'channel',
  roomName: 'old-project',
};
const serverFields: IssueFields = {
  title: 'Login fails on Safari 18',
  description: 'Seen by three people',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  assigneeId: null,
  dueDate: '2026-12-24',
  labels: [{ name: 'Bug', color: '#ef4444' }],
};
type Callbacks = {
  onSuccess?: (value: unknown) => void;
  onError?: (error: Error) => void;
};

function previewReturns(confirmation = 'token-1') {
  previewMutate.mockImplementation(
    (input: { roomId: string }, options: Callbacks) =>
      options.onSuccess?.({
        roomId: input.roomId,
        fields: serverFields,
        confirmation,
      })
  );
}

async function openFrom(source: IssueComposerSource) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = (isOpen: boolean) => (
    <QueryClientProvider client={client}>
      <IssueComposerDialog
        source={source}
        open={isOpen}
        onOpenChange={onOpenChange}
      />
    </QueryClientProvider>
  );
  const view = render(ui(true));
  if (!mockState.channelsFetch) {
    await waitFor(() =>
      expect(client.getQueryState(['channels'])?.fetchStatus).toBe('idle')
    );
  }
  await settle();
  return {
    client,
    setOpen: (isOpen: boolean) => view.rerender(ui(isOpen)),
  };
}

const press = async (ref: string) => {
  const result = await agent.act({ steps: [{ ref, action: 'press' }] });
  expect(result.ok, result.error?.message).toBe(true);
};
const setValue = (ref: string, value: string) =>
  agent.act({ steps: [{ ref, action: 'setValue', args: [value] }] });

async function previewInOps(source = dmSource) {
  const view = await openFrom(source);
  const picked = await setValue('Channel', 'operations');
  expect(picked.ok, picked.error?.message).toBe(true);
  await press('Preview in #operations');
  await settle();
  return view;
}

test('filing a channel message into its own channel creates at once', async () => {
  await openFrom(channelSource);
  await press('Create issue');

  expect(previewMutate).not.toHaveBeenCalled();
  expect(mutate).toHaveBeenCalledTimes(1);
  const [input] = mutate.mock.calls[0]!;
  expect(input).toEqual({
    roomId: 'eng',
    requestKey: expect.any(String),
    sourceMessageId: 'message-1',
    fields: expect.objectContaining({ title: 'Login fails on Safari' }),
  });
});

test('a DM source needs a channel before it can preview', async () => {
  await openFrom(dmSource);
  await press('Continue to preview');

  expect(
    await screen.findByText('Choose a channel.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeTruthy();
  expect(previewMutate).not.toHaveBeenCalled();
  expect(mutate).not.toHaveBeenCalled();
});

test('a source channel without Issues shows Choose a channel and blocks submit', async () => {
  await openFrom(randomChannelSource);

  expect(
    screen.getByRole('combobox', { name: 'Channel' }).textContent
  ).toContain('Choose a channel');
  await press('Continue to preview');

  expect(
    await screen.findByText('Choose a channel.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeTruthy();
  expect(previewMutate).not.toHaveBeenCalled();
  expect(mutate).not.toHaveBeenCalled();
});

test('an archived source channel starts with Choose a channel and blocks submit', async () => {
  await openFrom(archivedChannelSource);

  expect(
    screen.getByRole('combobox', { name: 'Channel' }).textContent
  ).toContain('Choose a channel');
  await press('Continue to preview');

  expect(
    await screen.findByText('Choose a channel.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeTruthy();
  expect(previewMutate).not.toHaveBeenCalled();
  expect(mutate).not.toHaveBeenCalled();
});

test('choosing a destination from a source channel without Issues goes to preview', async () => {
  previewReturns();
  await previewInOps(randomChannelSource);

  expect(previewMutate).toHaveBeenCalledTimes(1);
  expect(previewMutate.mock.calls[0]![0]).toEqual({
    roomId: 'ops',
    sourceMessageId: 'message-1',
    fields: expect.objectContaining({ title: 'Login fails on Safari' }),
  });
  expect(mutate).not.toHaveBeenCalled();
  expect(screen.getByRole('group', { name: 'Channel preview' })).toBeTruthy();
});

test('a channel list refetch keeps the chosen destination and draft', async () => {
  const { client } = await openFrom(channelSource);
  const picked = await setValue('Channel', 'operations');
  expect(picked.ok, picked.error?.message).toBe(true);
  await setValue('Title', 'Updated Safari bug');

  await act(() => client.refetchQueries({ queryKey: ['channels'] }));
  await settle();

  expect(
    screen.getByRole('combobox', { name: 'Channel' }).textContent
  ).toContain('operations');
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe(
    'Updated Safari bug'
  );
  expect(
    screen.getByRole('button', { name: 'Preview in #operations' })
  ).toBeTruthy();
});

test('the channel picker lists only open channels with Issues where the viewer can post', async () => {
  await openFrom(dmSource);

  for (const name of ['random', 'old-project', 'secret']) {
    const picked = await setValue('Channel', name);
    expect(picked.ok, `${name} should not be offered`).toBe(false);
  }
  const picked = await setValue('Channel', 'engineering');
  expect(picked.ok, picked.error?.message).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Preview in #engineering' })
  ).toBeTruthy();
});

test('cross-room filing previews the exact server card, then creates with its confirmation', async () => {
  previewReturns();
  await previewInOps();

  expect(previewMutate.mock.calls[0]![0]).toEqual({
    roomId: 'ops',
    sourceMessageId: 'message-1',
    fields: expect.objectContaining({ title: 'Login fails on Safari' }),
  });
  expect(
    screen.getByText(
      'Everyone in #operations can see this card. The original DM stays private.'
    )
  ).toBeTruthy();
  const card = screen.getByRole('group', { name: 'Channel preview' });
  for (const text of [
    'OPS',
    'Login fails on Safari 18',
    'In progress',
    'High',
    'Unassigned',
    'Due Dec 24',
    'Bug',
    'Seen by three people',
  ]) {
    expect(card.textContent, text).toContain(text);
  }
  expect(mutate).not.toHaveBeenCalled();

  await press('Create in #operations');
  expect(mutate.mock.calls[0]![0]).toEqual({
    roomId: 'ops',
    fields: serverFields,
    requestKey: expect.any(String),
    sourceMessageId: 'message-1',
    confirmation: 'token-1',
  });
});

test('filing into another channel warns who can read the original', async () => {
  previewReturns();
  await previewInOps(channelSource);

  expect(
    screen.getByText(
      'Everyone in #operations can see this card. Only people who can read #engineering can see the original message.'
    )
  ).toBeTruthy();
});

test('closing the dialog on the preview cancels without creating', async () => {
  previewReturns();
  const dialog = await previewInOps();
  dialog.setOpen(false);
  await settle();
  dialog.setOpen(true);
  await settle();

  expect(mutate).not.toHaveBeenCalled();
  expect(screen.queryByRole('group', { name: 'Channel preview' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Continue to preview' })
  ).toBeTruthy();
});

test('Back returns to the draft, and a changed draft needs a fresh preview', async () => {
  previewReturns('token-1');
  await previewInOps();
  await press('Back');

  expect(screen.queryByRole('group', { name: 'Channel preview' })).toBeNull();
  await setValue('Title', 'Login fails on every browser');
  previewReturns('token-2');
  await press('Preview in #operations');
  await settle();

  expect(previewMutate).toHaveBeenCalledTimes(2);
  expect(previewMutate.mock.calls[1]![0].fields.title).toBe(
    'Login fails on every browser'
  );
  await press('Create in #operations');
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(mutate.mock.calls[0]![0].confirmation).toBe('token-2');
});

test('PREVIEW_REQUIRED on create drops the preview and asks for a new one', async () => {
  previewReturns();
  mutate.mockImplementation((_input: unknown, options: Callbacks) =>
    options.onError?.(
      new ORPCError('PREVIEW_REQUIRED', {
        message: 'Preview the issue again before posting.',
      })
    )
  );
  await previewInOps();
  await press('Create in #operations');
  await settle();

  expect(screen.getByRole('alert').textContent).toBe(
    'Preview the issue again before posting.'
  );
  expect(toastError).toHaveBeenCalledWith(
    'Preview the issue again before posting.'
  );
  expect(screen.queryByRole('group', { name: 'Channel preview' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Preview in #operations' })
  ).toBeTruthy();
});

test('access revoked before confirming shows the error and keeps the preview', async () => {
  previewReturns();
  mutate.mockImplementation((_input: unknown, options: Callbacks) =>
    options.onError?.(
      new ORPCError('FORBIDDEN', {
        message: 'You cannot do that in this room.',
      })
    )
  );
  await previewInOps();
  await press('Create in #operations');
  await settle();

  expect(screen.getByRole('alert').textContent).toBe(
    'You cannot do that in this room.'
  );
  expect(toastError).toHaveBeenCalledWith('You cannot do that in this room.');
  expect(screen.getByRole('group', { name: 'Channel preview' })).toBeTruthy();
});

test('a draft cannot change while a preview is pending, and the preview matches the draft', async () => {
  let resolvePreview: (() => void) | undefined;
  previewMutate.mockImplementation(
    (input: { roomId: string; fields: IssueFields }, options: Callbacks) => {
      resolvePreview = () =>
        options.onSuccess?.({
          roomId: input.roomId,
          fields: input.fields,
          confirmation: 'token-pending',
        });
    }
  );
  const dialog = await openFrom(dmSource);
  await setValue('Channel', 'operations');
  await press('Preview in #operations');

  mockState.previewPending = true;
  dialog.setOpen(true);
  await settle();

  const titleInput = screen.getByLabelText('Title') as HTMLInputElement;
  const descriptionInput = screen.getByLabelText(
    'Description'
  ) as HTMLTextAreaElement;
  expect(titleInput.readOnly).toBe(true);
  expect(titleInput.disabled).toBe(false);
  expect(descriptionInput.readOnly).toBe(true);
  expect(descriptionInput.disabled).toBe(false);

  await setValue('Title', 'Edited while pending');
  await setValue('Description', 'Removed secret');
  expect(titleInput.value).toBe('Login fails on Safari');
  expect(descriptionInput.value).toBe('Login fails on Safari since the update');

  mockState.previewPending = false;
  act(() => resolvePreview?.());
  dialog.setOpen(true);
  await settle();

  const card = screen.getByRole('group', { name: 'Channel preview' });
  expect(card.textContent).toContain('Login fails on Safari');
  expect(card.textContent).toContain('Login fails on Safari since the update');
  expect(card.textContent).not.toContain('Edited while pending');
});

test('the preview keeps its channel name after the channel list drops that channel', async () => {
  previewReturns();
  const { client } = await previewInOps();

  mockState.channels = mockState.channels.filter((each) => each.id !== 'ops');
  await act(() => client.refetchQueries({ queryKey: ['channels'] }));
  await settle();

  expect(
    screen.getByRole('button', { name: 'Create in #operations' })
  ).toBeTruthy();
  expect(
    screen.getByText(
      'Everyone in #operations can see this card. The original DM stays private.'
    )
  ).toBeTruthy();
  expect(
    screen.getByRole('group', { name: 'Channel preview' }).textContent
  ).toContain('OPS');
});

test('a failed channels query shows an error and Try again recovers', async () => {
  mockState.channelsError = true;
  await openFrom(dmSource);

  expect(screen.getByText('Could not load channels.')).toBeTruthy();
  mockState.channelsError = false;
  await press('Try again');
  await settle();

  const picked = await setValue('Channel', 'operations');
  expect(picked.ok, picked.error?.message).toBe(true);
});

test('the missing-channel error clears once a destination is derived', async () => {
  let resolveChannels!: (value: unknown[]) => void;
  const loaded = mockState.channels;
  mockState.channelsFetch = () =>
    new Promise((resolve) => {
      resolveChannels = resolve;
    });
  await openFrom(channelSource);

  expect(
    screen.getByRole('combobox', { name: 'Channel' }).hasAttribute('disabled')
  ).toBe(true);
  await press('Continue to preview');
  expect(
    await screen.findByText('Choose a channel.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeTruthy();

  act(() => resolveChannels(loaded));
  await settle();

  expect(
    screen.queryByText('Choose a channel.', {
      selector: '[data-slot="field-error"]',
    })
  ).toBeNull();
  expect(screen.getByRole('button', { name: 'Create issue' })).toBeTruthy();
});

test('preview moves focus to the Channel preview group, not the Create button', async () => {
  previewReturns();
  await previewInOps();

  const card = screen.getByRole('group', { name: 'Channel preview' });
  expect(document.activeElement).toBe(card);
  expect(document.activeElement).not.toBe(
    screen.getByRole('button', { name: 'Create in #operations' })
  );
});

test('preserves typed title and description across remount when filing from a message', async () => {
  const replySource: IssueComposerSource = {
    messageId: 'reply-remount-1',
    roomId: 'eng',
    roomKind: 'channel',
    roomName: 'engineering',
    initialTitle: 'Original reply',
    initialDescription: 'Original body',
  };
  await openFrom(replySource);

  await setValue('Title', 'Edited reply title');
  await setValue('Description', 'Edited reply description');

  cleanup();
  await openFrom(replySource);

  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe(
    'Edited reply title'
  );
  expect(
    (screen.getByLabelText('Description') as HTMLTextAreaElement).value
  ).toBe('Edited reply description');
});
