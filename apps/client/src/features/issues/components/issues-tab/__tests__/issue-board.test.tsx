// @vitest-environment jsdom
import type { Issue, IssueStatus } from '@conduit/contract';
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { drag, lift } from '@/lib/__tests__/pointer';
import type * as IssueHooks from '@/services/issues/hooks';
import type { IssuePosition } from '@/services/issues/order';
import type * as IssueQueries from '@/services/issues/queries';
import { flattenIssues, roomIssuesQuery } from '@/services/issues/queries';

import { IssueBoard } from '../issue-board';
import {
  card,
  columnPoint,
  conflictError,
  focusedKey,
  issue,
  mutate,
  press,
  renderWith,
  resetHarness,
  settle,
  state,
  stubBoardLayout,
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
const onNew = vi.fn();

const renderBoard = (canEdit = true) =>
  renderWith((issues) => (
    <IssueBoard
      issues={issues}
      selectedKey={null}
      onOpen={onOpen}
      onNew={onNew}
      canEdit={canEdit}
    />
  ));

const column = (status: IssueStatus) =>
  document.querySelector<HTMLElement>(`[data-issue-column="${status}"]`)!;
const columnOf = (key: string) =>
  card(key).closest('[data-issue-column]')?.getAttribute('data-issue-column');
/** Drags a card onto a column. The card renders in the column it would land in, so the release goes to that element. */
async function dragTo(key: string, status: IssueStatus) {
  const from = card(key).getBoundingClientRect();
  await drag(
    card(key),
    [
      { x: from.left + 10, y: from.top + 10 },
      { x: from.left + 16, y: from.top + 16 },
      columnPoint(status),
    ],
    { release: false }
  );
  await lift(card(key), columnPoint(status));
}

const moveSaved = (
  key: string,
  status: IssueStatus,
  position?: IssuePosition,
  expectedRevision = 3
) =>
  expect(mutate).toHaveBeenCalledWith({
    id: `id-${key.split('-')[1]}`,
    expectedRevision,
    patch: position ? { status, position } : { status },
  });

beforeEach(() => {
  useRealHooks.value = false;
  realUpdate.mockReset();
  resetHarness();
  onOpen.mockReset();
  onNew.mockReset();
  stubBoardLayout();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('shows all five columns in workflow order, empty ones included', async () => {
  await renderBoard();

  const names = screen
    .getAllByRole('group')
    .map((group) => group.getAttribute('aria-label'))
    .filter((name) => name !== 'Issue board');
  expect(names).toEqual([
    'Backlog, 0 issues',
    'Todo, 1 issue',
    'In progress, 1 issue',
    'Done, 1 issue',
    'Canceled, 0 issues',
  ]);
  expect(
    within(column('TODO')).getByRole('button', {
      name: 'Open ENG-2 Write docs',
    })
  ).toBeTruthy();
});

test('each column header starts a new issue in its own status', async () => {
  await renderBoard();

  fireEvent.click(
    within(column('IN_PROGRESS')).getByRole('button', {
      name: 'New In progress issue',
    })
  );
  expect(onNew).toHaveBeenCalledWith('IN_PROGRESS');
});

test('a board the viewer cannot edit has no column New issue buttons', async () => {
  await renderBoard(false);

  expect(screen.queryByRole('button', { name: /^New .* issue$/ })).toBeNull();
});

describe('pointer drag', () => {
  test.each<[IssueStatus, IssuePosition]>([
    ['BACKLOG', { top: true }],
    ['IN_PROGRESS', { afterId: 'id-1' }],
    ['DONE', { afterId: 'id-3' }],
    ['CANCELED', { top: true }],
  ])(
    'dropping a Todo card on %s saves that status and position against the revision on screen',
    async (status, position) => {
      await renderBoard();

      await dragTo('ENG-2', status);

      expect(mutate).toHaveBeenCalledTimes(1);
      moveSaved('ENG-2', status, position);
    }
  );

  test('reordering within a column saves status and position and shows insertion feedback during drag', async () => {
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
    await renderBoard();

    const from = card('ENG-4').getBoundingClientRect();
    const above = card('ENG-2').getBoundingClientRect();
    const dropPoint = { x: above.left + 10, y: above.top + 5 };
    await drag(
      card('ENG-4'),
      [
        { x: from.left + 10, y: from.top + 10 },
        { x: from.left + 10, y: from.top + 2 },
        dropPoint,
      ],
      { release: false }
    );
    expect(
      column('TODO').querySelector('[data-drop-indicator]')
    ).not.toBeNull();
    expect(column('TODO').hasAttribute('data-over')).toBe(true);

    await lift(card('ENG-4'), dropPoint);

    expect(mutate).toHaveBeenCalledTimes(1);
    moveSaved('ENG-4', 'TODO', { beforeId: 'id-2' });
  });

  test('a drop back on its own column or a press that barely moves saves nothing', async () => {
    await renderBoard();

    await dragTo('ENG-2', 'TODO');
    await drag(card('ENG-2'), [
      { x: 210, y: 70 },
      { x: 211, y: 71 },
    ]);

    expect(mutate).not.toHaveBeenCalled();
  });

  test('a mouse press cancels pointerdown default so dragging never starts text selection, while touch does not', async () => {
    await renderBoard();
    const target = card('ENG-2');

    const mouseDown = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 210,
      clientY: 70,
    });
    target.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
      })
    );

    const touchDown = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientX: 210,
      clientY: 70,
    });
    target.dispatchEvent(touchDown);
    expect(touchDown.defaultPrevented).toBe(false);
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 2,
        pointerType: 'touch',
      })
    );
  });
});

describe('touch drag', () => {
  const touchPath = (status: IssueStatus) => {
    const from = card('ENG-2').getBoundingClientRect();
    return [
      { x: from.left + 10, y: from.top + 10 },
      { x: from.left + 16, y: from.top + 16 },
      columnPoint(status),
    ];
  };

  test('a finger held on a card drags it to another column and saves that status', async () => {
    await renderBoard();

    await drag(card('ENG-2'), touchPath('DONE'), {
      pointerType: 'touch',
      hold: 300,
      release: false,
    });
    await lift(card('ENG-2'), columnPoint('DONE'));

    expect(mutate).toHaveBeenCalledTimes(1);
    moveSaved('ENG-2', 'DONE', { afterId: 'id-3' });
  });

  test('the board stays still while a held card moves to another column', async () => {
    await renderBoard();
    const pressed = card('ENG-2');

    await drag(pressed, touchPath('DONE'), {
      pointerType: 'touch',
      hold: 300,
      release: false,
    });
    // The card now renders in Done, and touch events keep going to the element the finger pressed.
    expect(pressed.isConnected).toBe(false);
    const swipe = new Event('touchmove', { cancelable: true });
    pressed.dispatchEvent(swipe);
    expect(swipe.defaultPrevented).toBe(true);

    await lift(card('ENG-2'), columnPoint('DONE'));
    moveSaved('ENG-2', 'DONE', { afterId: 'id-3' });
  });

  test('a quick swipe over a card scrolls instead of moving it', async () => {
    await renderBoard();

    await drag(card('ENG-2'), touchPath('DONE'), { pointerType: 'touch' });

    expect(document.querySelector('[data-dragging]')).toBeNull();
    expect(columnOf('ENG-2')).toBe('TODO');
    expect(mutate).not.toHaveBeenCalled();
  });

  test('a canceled touch drag puts the card back without saving', async () => {
    await renderBoard();

    await drag(card('ENG-2'), touchPath('DONE'), {
      pointerType: 'touch',
      hold: 300,
      release: false,
    });
    fireEvent.pointerCancel(card('ENG-2'), {
      pointerId: 1,
      pointerType: 'touch',
      clientX: columnPoint('DONE').x,
      clientY: columnPoint('DONE').y,
    });
    await settle();

    expect(columnOf('ENG-2')).toBe('TODO');
    expect(mutate).not.toHaveBeenCalled();
  });

  test('a board the viewer cannot edit ignores a held finger', async () => {
    await renderBoard(false);

    await drag(card('ENG-2'), touchPath('DONE'), {
      pointerType: 'touch',
      hold: 300,
    });

    expect(columnOf('ENG-2')).toBe('TODO');
    expect(mutate).not.toHaveBeenCalled();
  });
});

describe('keyboard', () => {
  test('Space picks a card up, Right carries it a column over and Space drops it', async () => {
    await renderBoard();

    await press(card('ENG-2'), ' ');
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(true);
    expect(
      column('TODO').querySelector('[data-drop-indicator]')
    ).not.toBeNull();
    await press(card('ENG-2'), 'ArrowRight');
    expect(columnOf('ENG-2')).toBe('IN_PROGRESS');
    expect(
      column('IN_PROGRESS').querySelector('[data-drop-indicator]')
    ).not.toBeNull();
    expect(mutate).not.toHaveBeenCalled();
    await press(card('ENG-2'), ' ');

    moveSaved('ENG-2', 'IN_PROGRESS', { beforeId: 'id-1' });
  });

  test('Space and Up/Down reorder cards within the same column', async () => {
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
    await renderBoard();

    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowDown');
    await press(card('ENG-2'), ' ');

    moveSaved('ENG-2', 'TODO', { afterId: 'id-4' });
  });

  test('Escape puts a picked-up card back without saving', async () => {
    await renderBoard();

    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowLeft');
    await press(card('ENG-2'), 'Escape');

    expect(columnOf('ENG-2')).toBe('TODO');
    expect(mutate).not.toHaveBeenCalled();
  });

  test('focus stays on the card after a keyboard move lands in its new column', async () => {
    const view = await renderBoard();

    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowRight');
    await press(card('ENG-2'), ' ');
    await view.rerenderWith(
      state.issues.map((each) =>
        each.key === 'ENG-2'
          ? { ...each, status: 'IN_PROGRESS', revision: 4 }
          : each
      )
    );

    expect(columnOf('ENG-2')).toBe('IN_PROGRESS');
    expect(focusedKey()).toBe('ENG-2');
  });

  test('arrows move between columns and inside a column; J and K follow page order', async () => {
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
    await renderBoard();

    await press(card('ENG-2'), 'ArrowDown');
    expect(focusedKey()).toBe('ENG-4');
    await press(card('ENG-4'), 'ArrowUp');
    expect(focusedKey()).toBe('ENG-2');
    await press(card('ENG-2'), 'ArrowRight');
    expect(focusedKey()).toBe('ENG-1');
    await press(card('ENG-1'), 'ArrowRight');
    expect(focusedKey()).toBe('ENG-3');
    // Canceled is empty, so there is nothing further right.
    await press(card('ENG-3'), 'ArrowRight');
    expect(focusedKey()).toBe('ENG-3');
    await press(card('ENG-3'), 'k');
    expect(focusedKey()).toBe('ENG-1');
    await press(card('ENG-1'), 'j');
    expect(focusedKey()).toBe('ENG-3');
  });

  test('Enter is left to the card button, which opens the issue', async () => {
    await renderBoard();

    expect(await press(card('ENG-2'), 'Enter')).toBe(true);
    fireEvent.click(card('ENG-2'));
    expect(onOpen).toHaveBeenCalledWith('ENG-2');
  });

  test('S on a card opens the status picker and a choice saves it', async () => {
    await renderBoard();

    await press(card('ENG-2'), 's');
    fireEvent.click(await screen.findByRole('option', { name: /^Done/ }));
    await settle();

    moveSaved('ENG-2', 'DONE');
  });

  test('shortcuts are ignored while a board card is picked up for keyboard move', async () => {
    await renderBoard();

    await press(card('ENG-2'), ' ');
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(true);

    for (const key of ['j', 'k', 's', 'p', 'a', 'l']) {
      await press(card('ENG-2'), key);
      expect(focusedKey()).toBe('ENG-2');
      expect(screen.queryByRole('option')).toBeNull();
    }
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(true);
    expect(mutate).not.toHaveBeenCalled();
  });

  test('real useUpdateIssue with a list-only QueryClient keeps optimistic position and focus', async () => {
    useRealHooks.value = true;
    realUpdate.mockImplementation(() => new Promise<Issue>(() => {}));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const initial = threeIssues();
    queryClient.setQueryData(roomIssuesQuery('room-1').queryKey, {
      pages: [{ issues: initial, nextCursor: null }],
      pageParams: [undefined],
    });

    function LiveBoard() {
      const { data } = useInfiniteQuery({
        ...roomIssuesQuery('room-1'),
        staleTime: Infinity,
      });
      return (
        <IssueBoard
          issues={flattenIssues(data)}
          selectedKey={null}
          onOpen={onOpen}
          canEdit
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <LiveBoard />
      </QueryClientProvider>
    );
    await settle();

    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowRight');
    await press(card('ENG-2'), ' ');

    expect(realUpdate).toHaveBeenCalledTimes(1);
    expect(columnOf('ENG-2')).toBe('IN_PROGRESS');
    expect(focusedKey()).toBe('ENG-2');
  });
});

describe('read only', () => {
  test('a board the viewer cannot edit opens cards but never moves or edits them', async () => {
    await renderBoard(false);

    await dragTo('ENG-2', 'DONE');
    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowRight');
    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 's');

    expect(columnOf('ENG-2')).toBe('TODO');
    expect(screen.queryByRole('option')).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(card('ENG-2'));
    expect(onOpen).toHaveBeenCalledWith('ENG-2');
  });
});

describe('conflicts', () => {
  const winner = () => ({
    ...threeIssues()[1]!,
    status: 'DONE' as const,
    revision: 5,
  });

  async function loseMove() {
    mutate.mockRejectedValueOnce(conflictError(winner()));
    const view = await renderBoard();
    await press(card('ENG-2'), ' ');
    await press(card('ENG-2'), 'ArrowRight');
    await press(card('ENG-2'), ' ');
    return view;
  }

  test('a move lost to someone else shows the winning state and is not sent again', async () => {
    await loseMove();

    const dialog = await screen.findByRole('dialog', {
      name: 'ENG-2 changed while you were editing',
    });
    expect(
      within(dialog).getByText('Current status').nextElementSibling?.textContent
    ).toBe('Done');
    expect(
      within(dialog).getByText('Your change').nextElementSibling?.textContent
    ).toBe('In progress');
    expect(within(dialog).getByText('No changes were applied.')).toBeTruthy();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  test('Apply my change retries once against the winning revision', async () => {
    await loseMove();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Apply my change' })
    );
    await settle();

    expect(mutate).toHaveBeenCalledTimes(2);
    moveSaved('ENG-2', 'IN_PROGRESS', { beforeId: 'id-1' }, 5);
  });

  test('keeping the winning state sends nothing and returns focus to the card', async () => {
    const view = await loseMove();
    await view.rerenderWith(
      state.issues.map((each) => (each.key === 'ENG-2' ? winner() : each))
    );

    const dialog = await screen.findByRole('dialog');
    // A shortcut inside the dialog never reaches the board.
    await press(within(dialog).getByRole('button', { name: 'Keep Done' }), 'j');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep Done' }));
    await settle(300);

    expect(mutate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(focusedKey()).toBe('ENG-2'));
    expect(columnOf('ENG-2')).toBe('DONE');
  });

  test('overlapping saves do not drop the first conflict and queue multiple conflicts cleanly', async () => {
    const rejectors: ((error: unknown) => void)[] = [];
    mutate.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectors.push(reject);
        })
    );
    await renderBoard();

    await dragTo('ENG-1', 'DONE');
    await dragTo('ENG-2', 'IN_PROGRESS');
    expect(rejectors).toHaveLength(2);

    const winner1 = {
      ...threeIssues()[0]!,
      status: 'CANCELED' as const,
      revision: 6,
    };
    const winner2 = winner();

    await act(async () => {
      rejectors[0]!(conflictError(winner1));
    });
    expect(
      await screen.findByRole('dialog', {
        name: 'ENG-1 changed while you were editing',
      })
    ).toBeTruthy();

    await act(async () => {
      rejectors[1]!(conflictError(winner2));
    });
    // The second conflict queues behind ENG-1 without overwriting it.
    expect(
      screen.getByRole('dialog', {
        name: 'ENG-1 changed while you were editing',
      })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Keep Canceled' }));
    await settle();

    expect(
      await screen.findByRole('dialog', {
        name: 'ENG-2 changed while you were editing',
      })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Keep Done' }));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
