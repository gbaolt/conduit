// @vitest-environment jsdom
import type { Issue } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { drag, lift } from '@/lib/__tests__/pointer';
import type * as IssueHooks from '@/services/issues/hooks';
import type * as IssueQueries from '@/services/issues/queries';
import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { IssueBoard } from '../issue-board';
import { IssueList } from '../issue-list';
import {
  card,
  focusedKey,
  issue,
  listGroupPoint,
  mutate,
  press,
  renderWith,
  resetHarness,
  settle,
  state,
  stubListLayout,
  threeIssues,
} from './issue-commands-harness';

const realUpdate = vi.hoisted(() => vi.fn());
const useRealHooks = vi.hoisted(() => ({ value: false }));

vi.mock('@/lib/orpc', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  client: { issues: { update: realUpdate } },
}));
vi.mock('@conduit/ui/components/toast', () => ({
  toast: { error: vi.fn() },
}));
vi.mock('@/services/issues/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof IssueHooks>();
  const harness = (await import('./issue-commands-harness')).mocks.hooks();
  return {
    useUpdateIssue: () =>
      useRealHooks.value ? actual.useUpdateIssue() : harness.useUpdateIssue(),
    conflictOf: (error: unknown) =>
      useRealHooks.value ? actual.conflictOf(error) : harness.conflictOf(error),
  };
});
vi.mock('@/services/issues/queries', async (importOriginal) => {
  const actual = await importOriginal<typeof IssueQueries>();
  const harness = (await import('./issue-commands-harness')).mocks.queries();
  return {
    ...actual,
    roomIssuesQuery: (...args: Parameters<typeof actual.roomIssuesQuery>) =>
      useRealHooks.value
        ? actual.roomIssuesQuery(...args)
        : harness.roomIssuesQuery(args[0]),
    flattenIssues: (data: Parameters<typeof actual.flattenIssues>[0]) =>
      useRealHooks.value
        ? actual.flattenIssues(data)
        : harness.flattenIssues(data),
  };
});
vi.mock('@/services/rooms/queries', async () =>
  (await import('./issue-commands-harness')).mocks.rooms()
);
vi.mock('@/services/workspaces/queries', async () =>
  (await import('./issue-commands-harness')).mocks.workspaces()
);
vi.mock('@/services/workspaces/hooks', async () =>
  (await import('./issue-commands-harness')).mocks.role()
);

const onOpen = vi.fn();

/** The workspace form: no `canEdit`, so access is read for the issue a command targets. */
const renderList = (canEdit?: boolean, reorderable = false) =>
  renderWith((issues) => (
    <IssueList
      issues={issues}
      selectedKey={null}
      onOpen={onOpen}
      canEdit={canEdit}
      reorderable={reorderable}
    />
  ));

const groupOf = (key: string) =>
  card(key).closest('[data-issue-group]')?.getAttribute('data-issue-group');

const saved = (patch: object) =>
  expect(mutate).toHaveBeenCalledWith({
    id: 'id-2',
    expectedRevision: 3,
    patch,
  });

beforeEach(() => {
  useRealHooks.value = false;
  realUpdate.mockReset();
  resetHarness();
  onOpen.mockReset();
  stubListLayout();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('navigation', () => {
  test('J, K and the up and down arrows walk the rows across groups', async () => {
    await renderList();

    await press(card('ENG-1'), 'j');
    expect(focusedKey()).toBe('ENG-2');
    await press(card('ENG-2'), 'ArrowDown');
    expect(focusedKey()).toBe('ENG-3');
    await press(card('ENG-3'), 'k');
    expect(focusedKey()).toBe('ENG-2');
    await press(card('ENG-2'), 'ArrowUp');
    expect(focusedKey()).toBe('ENG-1');
    await press(card('ENG-1'), 'K');
    expect(focusedKey()).toBe('ENG-1');
  });

  test('Enter is left to the row button, which opens the issue', async () => {
    await renderList();

    expect(await press(card('ENG-2'), 'Enter')).toBe(true);
    fireEvent.click(card('ENG-2'));
    expect(onOpen).toHaveBeenCalledWith('ENG-2');
  });

  test('a chord with a modifier is never a command', async () => {
    await renderList();

    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
      expect(await press(card('ENG-1'), 'j', { [modifier]: true })).toBe(true);
      expect(focusedKey()).toBe('ENG-1');
      await press(card('ENG-1'), 's', { [modifier]: true });
      expect(screen.queryByRole('option')).toBeNull();
    }
  });
});

describe('commands', () => {
  test('S then a number sets the status, and focus follows the row to its new group', async () => {
    const view = await renderList();
    mutate.mockImplementationOnce(async () => {
      view.rerenderNow(
        state.issues.map((each) =>
          each.key === 'ENG-2' ? { ...each, status: 'DONE' } : each
        )
      );
    });

    await press(card('ENG-2'), 's');
    const search = await screen.findByRole('combobox', {
      name: 'Change status for ENG-2',
    });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(document.activeElement!, { key: '4' });
    await settle(300);

    saved({ status: 'DONE' });
    expect(screen.queryByRole('option')).toBeNull();
    await waitFor(() => expect(focusedKey()).toBe('ENG-2'));
    expect(
      screen.getByRole('button', { name: /^Done/, expanded: true })
    ).toBeTruthy();
  });

  test('P sets the priority', async () => {
    await renderList();

    await press(card('ENG-2'), 'p');
    fireEvent.click(await screen.findByRole('option', { name: /^Urgent/ }));
    await settle();

    saved({ priority: 'URGENT' });
  });

  test('A sets the assignee', async () => {
    await renderList();

    await press(card('ENG-2'), 'a');
    fireEvent.click(await screen.findByRole('option', { name: /Maya Chen/ }));
    await settle();

    saved({ assigneeId: 'user-2' });
  });

  test('L toggles a label and stays open for the next one', async () => {
    await renderList();

    await press(card('ENG-2'), 'l');
    fireEvent.click(await screen.findByRole('option', { name: 'Bug' }));
    await settle();

    saved({ labels: [{ name: 'Bug', color: '#ef4444' }] });
    expect(screen.getByRole('option', { name: 'Bug' })).toBeTruthy();
  });

  test('typing in the picker stays typing: no focus moves and no second picker', async () => {
    await renderList();

    await press(card('ENG-2'), 's');
    const search = await screen.findByRole('combobox', {
      name: 'Change status for ENG-2',
    });
    await press(search, 'j');
    await press(search, 'p');

    expect(document.activeElement).toBe(search);
    expect(screen.queryByRole('combobox', { name: /priority/ })).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
  });

  test('Escape closes the picker and returns focus to the row', async () => {
    await renderList();

    await press(card('ENG-2'), 's');
    const search = await screen.findByRole('combobox', {
      name: 'Change status for ENG-2',
    });
    fireEvent.keyDown(search, { key: 'Escape' });
    await settle(300);

    expect(screen.queryByRole('option')).toBeNull();
    await waitFor(() => expect(focusedKey()).toBe('ENG-2'));
  });

  test('clears an open command menu when the issue leaves a filtered list so clearing the filter does not reopen it', async () => {
    const view = await renderList();

    await press(card('ENG-2'), 'l');
    expect(await screen.findByRole('option', { name: 'Bug' })).toBeTruthy();

    await view.rerenderWith(
      state.issues.filter((each) => each.key !== 'ENG-2')
    );
    expect(screen.queryByRole('option')).toBeNull();

    await view.rerenderWith([
      ...state.issues,
      issue({
        id: 'id-2',
        number: 2,
        key: 'ENG-2',
        title: 'Write docs',
        status: 'TODO',
      }),
    ]);
    expect(screen.queryByRole('option')).toBeNull();
  });

  test('clears pending focus restore when the saved issue leaves a filtered list', async () => {
    const view = await renderList();
    const initial = [...state.issues];

    await press(card('ENG-2'), 'l');
    fireEvent.click(await screen.findByRole('option', { name: 'Bug' }));
    await settle();

    await view.rerenderWith(initial.filter((each) => each.key !== 'ENG-2'));
    (document.activeElement as HTMLElement | null)?.blur();
    await view.rerenderWith(initial);

    expect(focusedKey()).not.toBe('ENG-2');
  });

  test('does not overwrite a user-initiated focus change inside the list while a restore is pending', async () => {
    const view = await renderList();

    await press(card('ENG-2'), 'l');
    fireEvent.click(await screen.findByRole('option', { name: 'Bug' }));
    await settle();

    // Close the label menu and move focus to ENG-3 before a subsequent rerender.
    card('ENG-3').focus();
    await view.rerenderWith([...state.issues]);

    expect(focusedKey()).toBe('ENG-3');
  });
});

describe('access', () => {
  test('access is read per channel, not per row, and only when a command targets an issue', async () => {
    state.issues = [
      ...state.issues,
      issue({ id: 'id-4', number: 4, key: 'ENG-4', status: 'TODO' }),
      issue({ id: 'id-5', number: 5, key: 'ENG-5', status: 'BACKLOG' }),
    ];
    await renderList();
    expect(state.roomFetches).toBe(1);

    await press(card('ENG-2'), 's');
    await screen.findByRole('option', { name: /^Done/ });

    // The picker's own read may refresh the stale channel once; five rows still never mean five reads.
    expect(state.roomFetches).toBeLessThanOrEqual(2);
  });

  test('an archived channel opens no picker, even with no canEdit given', async () => {
    state.room = { ...state.room, archivedAt: new Date() };
    await renderList();

    await press(card('ENG-2'), 's');
    await settle(100);

    expect(screen.queryByRole('option')).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
  });

  test('canEdit false opens no picker but still navigates', async () => {
    await renderList(false);

    await press(card('ENG-2'), 'l');
    await press(card('ENG-2'), 'j');

    expect(screen.queryByRole('option')).toBeNull();
    expect(focusedKey()).toBe('ENG-3');
  });
});

describe('reorder', () => {
  test('reorders within a status group by pointer drag and saves status and position', async () => {
    state.issues = [
      ...threeIssues(),
      issue({
        id: 'id-4',
        number: 4,
        key: 'ENG-4',
        title: 'Triage',
        status: 'TODO',
      }),
    ];
    await renderList(true, true);

    const from = card('ENG-4').getBoundingClientRect();
    const above = card('ENG-2').getBoundingClientRect();
    const target = { x: above.left + 40, y: above.top + 4 };
    await drag(
      card('ENG-4'),
      [
        { x: from.left + 40, y: from.top + 10 },
        { x: from.left + 40, y: from.top + 2 },
        target,
      ],
      { release: false }
    );
    expect(
      document.querySelector('[data-issue-group="TODO"] [data-drop-indicator]')
    ).not.toBeNull();

    await lift(card('ENG-4'), target);

    expect(mutate).toHaveBeenCalledWith({
      id: 'id-4',
      expectedRevision: 3,
      patch: { status: 'TODO', position: { beforeId: 'id-2' } },
    });
  });

  test('reveals empty status destinations during drag and drops onto an empty group with { top: true }', async () => {
    await renderList(true, true);
    expect(document.querySelector('[data-issue-group="BACKLOG"]')).toBeNull();

    const from = card('ENG-2').getBoundingClientRect();
    await drag(
      card('ENG-2'),
      [
        { x: from.left + 40, y: from.top + 10 },
        { x: from.left + 40, y: from.top + 20 },
      ],
      { release: false }
    );
    expect(
      document.querySelector('[data-issue-group="BACKLOG"]')
    ).not.toBeNull();
    expect(
      document.querySelector(
        '[data-issue-group="BACKLOG"] [data-empty-drop-target]'
      )
    ).not.toBeNull();

    const backlogPoint = listGroupPoint('BACKLOG');
    fireEvent.pointerMove(card('ENG-2'), {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: -1,
      buttons: 1,
      clientX: backlogPoint.x,
      clientY: backlogPoint.y,
    });
    await settle();
    await lift(card('ENG-2'), backlogPoint);

    expect(mutate).toHaveBeenCalledWith({
      id: 'id-2',
      expectedRevision: 3,
      patch: { status: 'BACKLOG', position: { top: true } },
    });
  });

  test('Space and arrows reorder within and across status groups, including empty destinations, while ignoring shortcuts', async () => {
    state.issues = [
      ...threeIssues(),
      issue({
        id: 'id-4',
        number: 4,
        key: 'ENG-4',
        title: 'Triage',
        status: 'TODO',
      }),
    ];
    await renderList(true, true);

    await press(card('ENG-2'), ' ');
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(true);
    // Shortcuts are ignored while picked up.
    await press(card('ENG-2'), 's');
    expect(screen.queryByRole('option')).toBeNull();
    // Move down within TODO past ENG-4, then down again into empty BACKLOG.
    await press(card('ENG-2'), 'ArrowDown');
    expect(groupOf('ENG-2')).toBe('TODO');
    await press(card('ENG-2'), 'ArrowDown');
    expect(groupOf('ENG-2')).toBe('BACKLOG');
    await press(card('ENG-2'), ' ');

    expect(mutate).toHaveBeenCalledWith({
      id: 'id-2',
      expectedRevision: 3,
      patch: { status: 'BACKLOG', position: { top: true } },
    });
  });

  test('Escape cancels a keyboard move without saving', async () => {
    await renderList(true, true);

    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowRight');
    expect(groupOf('ENG-2')).toBe('BACKLOG');
    await press(card('ENG-2'), 'Escape');

    expect(groupOf('ENG-2')).toBe('TODO');
    expect(mutate).not.toHaveBeenCalled();
  });

  test('read-only room list ignores drag and Space moves', async () => {
    await renderList(false, true);

    await press(card('ENG-2'), ' ');
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(false);
    await press(card('ENG-2'), 'ArrowDown');
    await press(card('ENG-2'), ' ');

    expect(mutate).not.toHaveBeenCalled();
  });

  test('shared QueryClient optimistic reorder in List reflects immediately in Board and rolls back on failure', async () => {
    useRealHooks.value = true;
    let rejectMove!: (error: Error) => void;
    realUpdate.mockImplementation(
      () =>
        new Promise<Issue>((_resolve, reject) => {
          rejectMove = reject;
        })
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const initial = [
      {
        ...issue({ id: 'id-1', number: 1, key: 'ENG-1', status: 'TODO' }),
        rank: 100,
      } as Issue,
      {
        ...issue({ id: 'id-2', number: 2, key: 'ENG-2', status: 'TODO' }),
        rank: 200,
      } as Issue,
    ];
    queryClient.setQueryData(roomIssuesQuery('room-1').queryKey, {
      pages: [{ issues: initial, nextCursor: null }],
      pageParams: [undefined],
    });

    function LiveSharedViews() {
      const { data } = useInfiniteQuery({
        ...roomIssuesQuery('room-1'),
        staleTime: Infinity,
      });
      const issues = flattenIssues(data);
      return (
        <>
          <IssueList
            issues={issues}
            selectedKey={null}
            onOpen={onOpen}
            canEdit
            reorderable
          />
          <IssueBoard
            issues={issues}
            selectedKey={null}
            onOpen={onOpen}
            canEdit
          />
        </>
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <LiveSharedViews />
      </QueryClientProvider>
    );
    await settle();

    const listOrder = () =>
      [
        ...document.querySelectorAll(
          '[data-issue-group="TODO"] [data-issue-key]'
        ),
      ].map((el) => el.getAttribute('data-issue-key'));
    const boardOrder = () =>
      [
        ...document.querySelectorAll(
          '[data-issue-column="TODO"] [data-issue-key]'
        ),
      ].map((el) => el.getAttribute('data-issue-key'));

    expect(listOrder()).toEqual(['ENG-1', 'ENG-2']);
    expect(boardOrder()).toEqual(['ENG-1', 'ENG-2']);

    const row2 = document.querySelector<HTMLElement>(
      '[data-issue-group="TODO"] [data-issue-key="ENG-2"]'
    )!;
    await press(row2, ' ');
    await press(row2, 'ArrowUp');
    await press(row2, ' ');

    expect(realUpdate).toHaveBeenCalledTimes(1);
    expect(listOrder()).toEqual(['ENG-2', 'ENG-1']);
    expect(boardOrder()).toEqual(['ENG-2', 'ENG-1']);

    rejectMove(new Error('Network down'));
    await waitFor(() => {
      expect(listOrder()).toEqual(['ENG-1', 'ENG-2']);
      expect(boardOrder()).toEqual(['ENG-1', 'ENG-2']);
    });
  });
});
