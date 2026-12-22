// @vitest-environment jsdom
import type { IssueEvent } from '@conduit/contract';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  agent,
  issue,
  queriesMock,
  remove,
  resetState,
  servicesMock,
  settle,
  state,
  update,
} from '../../issues-tab/__tests__/fixtures';
import { renderTab } from '../../issues-tab/__tests__/render-tab';

vi.mock('@/services/issues/queries', () => queriesMock());
vi.mock('@/services/issues/hooks', () => servicesMock.hooks());
vi.mock('@/services/rooms/queries', () => servicesMock.rooms());
vi.mock('@/services/room-tabs/queries', () => servicesMock.tabs());
vi.mock('@/services/messages/queries', () => servicesMock.messages());
vi.mock('@/services/workspaces/queries', () => ({
  membersQuery: {
    queryKey: ['workspace'],
    queryFn: async () =>
      state.members.map((member) => ({ ...member, status: 'active' })),
  },
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceRole: () => 'member',
}));
vi.mock('../../dialogs/issue-composer-dialog', () => ({
  IssueComposerDialog: () => null,
}));
vi.mock('@/features/messages/components/conversation/conversation', () => ({
  Conversation: ({
    autoFocus,
    issue,
  }: {
    autoFocus?: boolean;
    issue?: { id: string; leading: ReactNode };
  }) => (
    <div data-testid="log">
      {issue?.leading}
      <div data-autofocus={String(autoFocus)} data-issue={issue?.id}>
        Conversation
      </div>
    </div>
  ),
}));

const event = (
  revision: number,
  changes: IssueEvent['changes']
): IssueEvent => ({
  issueId: 'id-1',
  revision,
  actorId: 'user-2',
  createdAt: new Date('2026-12-18T10:32:00Z'),
  changes,
});

beforeEach(() => {
  resetState();
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(cleanup);

test('the issue scrolls with its thread, above the log', async () => {
  await renderTab('?issue=ENG-1');

  const log = screen.getByTestId('log');
  const title = screen.getByLabelText<HTMLTextAreaElement>('Title');
  expect(title.value).toBe('Fix login');
  expect(log.contains(title)).toBe(true);
  expect(log.contains(screen.getByLabelText('Description'))).toBe(true);
  expect(log.contains(screen.getByRole('combobox', { name: 'Status' }))).toBe(
    true
  );
  const conversation = screen.getByText('Conversation');
  expect(conversation.dataset.issue).toBe('id-1');
  // Opening an issue must not pull focus into the reply box.
  expect(conversation.dataset.autofocus).toBe('false');
});

test('every field sits inline with its value, and an unset field says so', async () => {
  state.issues = [
    issue({
      priority: 'NONE',
      assigneeId: null,
      dueDate: null,
      labels: [],
    }),
  ];
  await renderTab('?issue=ENG-1');

  const shown = (name: string) => screen.getByLabelText(name).textContent;
  expect(shown('Status')).toBe('In progress');
  expect(shown('Priority')).toBe('No priority');
  expect(shown('Assignee')).toContain('Unassigned');
  expect(shown('Due date')).toBe('No due date');
  expect(shown('Labels')).toBe('No labels');
  expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
});

test('several labels show the first and a count', async () => {
  state.issues = [
    issue({
      labels: ['Bug', 'Design', 'Mobile'].map((name) => ({
        id: name,
        name,
        color: '#ef4444',
      })),
    }),
  ];
  await renderTab('?issue=ENG-1');

  expect(screen.getByLabelText('Labels').textContent).toBe('Bug+2');
});

test('repeat clicks on a field do not select its text, and a first click keeps its default', async () => {
  state.issues = [issue({ dueDate: null })];
  await renderTab('?issue=ENG-1');

  // fireEvent returns false when a handler prevented the default.
  for (const name of ['Status', 'Priority', 'Due date']) {
    const trigger = screen.getByLabelText(name);
    expect(fireEvent.mouseDown(trigger, { detail: 1 })).toBe(true);
    expect(fireEvent.mouseDown(trigger, { detail: 2 })).toBe(false);
    expect(fireEvent.mouseDown(trigger, { detail: 3 })).toBe(false);
  }
});

test('an overdue open issue says so on its due date', async () => {
  state.issues = [issue({ dueDate: '2020-01-02' })];
  await renderTab('?issue=ENG-1');

  expect(screen.getByLabelText('Due date, overdue').textContent).toContain(
    'Jan 2'
  );
});

test('someone who cannot edit reads every set value and gets no controls', async () => {
  const { room } = state;
  state.room = { ...room, archivedAt: new Date('2026-12-01T00:00:00Z') };
  state.issues = [
    issue({
      priority: 'NONE',
      dueDate: '2020-01-02',
      labels: ['Bug', 'Design'].map((name) => ({
        id: name,
        name,
        color: '#ef4444',
      })),
    }),
  ];
  try {
    await renderTab('?issue=ENG-1');

    const fields = screen.getByRole('list', { name: 'Issue fields' });
    expect(fields.textContent).toContain('Status: In progress');
    expect(fields.textContent).toContain('Due date, overdue: Thu, Jan 2');
    expect(fields.textContent).toContain('Label: Bug');
    expect(fields.textContent).toContain('Label: Design');
    expect(fields.textContent).not.toContain('No priority');
    expect(fields.querySelector('button')).toBeNull();
  } finally {
    state.room = room;
  }
});

test('an empty description is one line', async () => {
  await renderTab('?issue=ENG-1');

  const description = screen.getByLabelText<HTMLTextAreaElement>('Description');
  expect(description.rows).toBe(1);
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

test('a long description shows three lines until Show more, and focus still edits it', async () => {
  state.issues = [issue({ description: 'Line\n'.repeat(12) })];
  // jsdom has no layout, so the textarea reports text taller than its box.
  const scrollHeight = vi
    .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
    .mockReturnValue(200);
  const clientHeight = vi
    .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
    .mockReturnValue(80);
  try {
    await renderTab('?issue=ENG-1');
    const description =
      screen.getByLabelText<HTMLTextAreaElement>('Description');
    expect(description.className).toContain('max-h-');

    const more = screen.getByRole('button', { name: 'Show more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(description.className).not.toContain('max-h-');
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(description.className).toContain('max-h-');

    fireEvent.focus(description);
    expect(description.className).not.toContain('max-h-');
    expect(description.readOnly).toBe(false);
  } finally {
    scrollHeight.mockRestore();
    clientHeight.mockRestore();
  }
});

test('an agent changing Status patches only status against the revision', async () => {
  const { client } = await renderTab('?issue=ENG-1');
  update.mockImplementation(({ patch }: { patch: object }) =>
    client.setQueryData(['issue', 'ENG-1'], { ...state.issues[0], ...patch })
  );

  const result = await agent.act({
    steps: [{ ref: 'Status', action: 'setValue', args: ['Done'] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(update).toHaveBeenCalledExactlyOnceWith({
    id: 'id-1',
    expectedRevision: 3,
    patch: { status: 'DONE' },
  });
});

test('a title an agent sets saves at once, and a person saves on blur', async () => {
  await renderTab('?issue=ENG-1');

  const set = await agent.act({
    steps: [{ ref: 'Title', action: 'setValue', args: ['Fix sign in'] }],
  });
  expect(set.ok, set.error?.message).toBe(true);
  expect(update).toHaveBeenCalledExactlyOnceWith(
    {
      id: 'id-1',
      expectedRevision: 3,
      patch: { title: 'Fix sign in' },
    },
    { onSettled: expect.any(Function) }
  );

  update.mockClear();
  const description = screen.getByLabelText<HTMLTextAreaElement>('Description');
  description.focus();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value'
    )!.set!;
    setter.call(description, 'Steps to reproduce');
    description.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(update).not.toHaveBeenCalled();
  await act(async () => description.blur());
  expect(update).toHaveBeenCalledExactlyOnceWith(
    {
      id: 'id-1',
      expectedRevision: 3,
      patch: { description: 'Steps to reproduce' },
    },
    { onSettled: expect.any(Function) }
  );
});

test('a live edit preserves a dirty draft and its original revision', async () => {
  const { client } = await renderTab('?issue=ENG-1');
  const title = screen.getByLabelText<HTMLTextAreaElement>('Title');
  title.focus();
  fireEvent.input(title, { target: { value: 'My draft' } });
  await act(async () => {
    client.setQueryData(
      ['issue', 'ENG-1'],
      issue({ revision: 4, title: 'Remote' })
    );
  });
  await settle();
  expect(title.value).toBe('My draft');
  await act(async () => title.blur());
  expect(update).toHaveBeenCalledExactlyOnceWith(
    { id: 'id-1', expectedRevision: 3, patch: { title: 'My draft' } },
    { onSettled: expect.any(Function) }
  );
});

test('an inline title over 256 characters shows the limit error and does not save', async () => {
  await renderTab('?issue=ENG-1');
  const title = screen.getByLabelText<HTMLTextAreaElement>('Title');
  const overlong = 'a'.repeat(257);
  title.focus();
  fireEvent.input(title, { target: { value: overlong } });
  await act(async () => title.blur());

  expect(screen.getByRole('alert').textContent).toBe(
    'Use 256 characters or fewer.'
  );
  expect(update).not.toHaveBeenCalled();
  expect(title.value).toBe(overlong);

  title.focus();
  fireEvent.input(title, { target: { value: 'Short title' } });
  await act(async () => title.blur());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(update).toHaveBeenCalledExactlyOnceWith(
    { id: 'id-1', expectedRevision: 3, patch: { title: 'Short title' } },
    { onSettled: expect.any(Function) }
  );
});

test('opening a docked issue moves focus inside so Escape works immediately', async () => {
  const { onUrlUpdate } = await renderTab('?issue=ENG-1');
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Issue ENG-1' })
  );
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await settle();
  expect(onUrlUpdate.mock.calls.at(-1)![0].searchParams.has('issue')).toBe(
    false
  );
});

test('a valid key in another channel is unavailable', async () => {
  state.issues = [issue({ roomId: 'elsewhere' })];
  await renderTab('?issue=ENG-1');
  expect(screen.getByText("This issue isn't available")).toBeTruthy();
});

test('Escape closes the panel', async () => {
  const { onUrlUpdate } = await renderTab('?issue=ENG-1');
  fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
  await settle();

  expect(onUrlUpdate.mock.calls.at(-1)![0].searchParams.has('issue')).toBe(
    false
  );
});

test('Escape on an open Status select closes only the select', async () => {
  const { onUrlUpdate } = await renderTab('?issue=ENG-1');
  const trigger = screen.getByRole('combobox', { name: 'Status' });
  fireEvent.click(trigger);
  await settle();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  onUrlUpdate.mockClear();

  fireEvent.keyDown(trigger, { key: 'Escape' });
  await settle();

  expect(onUrlUpdate).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Title')).toBeTruthy();
});

test('a deleted issue stops rendering after a failed refetch', async () => {
  const { client } = await renderTab('?issue=ENG-1');
  expect(screen.getByLabelText('Title')).toBeTruthy();
  state.issues = [];
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['issue', 'ENG-1'] });
  });
  await settle();
  expect(screen.queryByLabelText('Title')).toBeNull();
  expect(screen.getByText("This issue isn't available")).toBeTruthy();
});

test('an issue that is not readable shows an unavailable state', async () => {
  await renderTab('?issue=ENG-9');

  expect(screen.getByText("This issue isn't available")).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Close issue' })).toBeTruthy();
});

test('a source reply links to its own DM and thread', async () => {
  state.issues = [issue({ sourceMessageId: 'msg-1' })];
  await renderTab('?issue=ENG-1');
  const source = await screen.findByRole('link', {
    name: 'View original message',
  });
  expect(source.getAttribute('href')).toBe(
    '/dms/dm-1?thread=parent-1&message=msg-1'
  );
});

test('history reads old to new, names the creator step, and hides a deletion', async () => {
  state.issues = [issue({ sourceMessageId: 'msg-1' })];
  state.history = [
    event(3, {
      status: { before: 'IN_PROGRESS', after: 'DONE' },
      rank: { before: 512, after: 0 },
    }),
    event(2, { rank: { before: 1024, after: 512 } }),
    event(4, { deleted: { before: false, after: true } }),
    event(1, { status: { before: null, after: 'IN_PROGRESS' } }),
  ];
  await renderTab('?issue=ENG-1');
  screen.getByRole('button', { name: 'History' }).click();
  await settle();

  const item = (await screen.findByText('→')).closest('li')!;
  expect(item.textContent).toBe('StatusIn progress→Done');
  expect(screen.getByText('Created the issue from a message')).toBeTruthy();
  expect(screen.getByText('Reordered the issue')).toBeTruthy();
  expect(screen.getAllByText(/^Dec 18, /)).toHaveLength(3);
  expect(screen.queryByText('Conversation')).toBeNull();
});

test('deleting needs the confirm button, and Cancel deletes nothing', async () => {
  await renderTab('?issue=ENG-1');

  const open = await agent.act({
    steps: [
      {
        ref: 'More actions for ENG-1',
        action: 'press',
        args: ['Delete issue'],
      },
    ],
  });
  expect(open.ok, open.error?.message).toBe(true);
  await settle();
  expect(screen.getByText('Delete ENG-1?')).toBeTruthy();
  expect(
    screen.getByText(
      /This permanently deletes “Fix login”, its card in #engineering, and all 4 replies in its thread\./
    )
  ).toBeTruthy();

  screen.getByRole('button', { name: 'Cancel' }).click();
  await settle();
  expect(screen.queryByText('Delete ENG-1?')).toBeNull();
  expect(remove).not.toHaveBeenCalled();
});

test('an agent refused the confirmation does not delete; a person confirming does, and the panel closes', async () => {
  const { onUrlUpdate } = await renderTab('?issue=ENG-1');
  screen.getByRole('button', { name: 'More actions for ENG-1' }).click();
  await settle();
  screen.getByRole('menuitem', { name: 'Delete issue' }).click();
  await settle();

  const refusing = (await import('@ui-sdk/react/agent')).createAgent({
    allow: (step) => !step.confirm,
  });
  const refused = await refusing.act({
    steps: [{ ref: 'Delete issue', action: 'press' }],
  });
  expect(refused.ok).toBe(false);
  expect(remove).not.toHaveBeenCalled();

  remove.mockImplementation(
    (_input: unknown, options: { onSuccess: () => void }) => options.onSuccess()
  );
  const confirm = screen
    .getAllByRole('button', { name: 'Delete issue' })
    .at(-1)!;
  expect(confirm.getAttribute('data-agent-confirm')).toBe(
    'Deletes ENG-1, its card and every reply in its thread'
  );
  confirm.click();
  await settle();
  expect(remove.mock.calls[0]![0]).toEqual({
    id: 'id-1',
    expectedRevision: 3,
  });
  expect(onUrlUpdate.mock.calls.at(-1)![0].searchParams.has('issue')).toBe(
    false
  );
});
