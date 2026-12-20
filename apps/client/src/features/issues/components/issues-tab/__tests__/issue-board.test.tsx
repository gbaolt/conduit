// @vitest-environment jsdom
import type { IssueStatus } from '@conduit/contract';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { drag, lift } from '@/lib/__tests__/pointer';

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

vi.mock('@/services/issues/hooks', async () =>
  (await import('./issue-commands-harness')).mocks.hooks()
);
vi.mock('@/services/issues/queries', async () =>
  (await import('./issue-commands-harness')).mocks.queries()
);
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

const renderBoard = (canEdit = true) =>
  renderWith((issues) => (
    <IssueBoard
      issues={issues}
      selectedKey={null}
      onOpen={onOpen}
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

const moveSaved = (key: string, status: IssueStatus, expectedRevision = 3) =>
  expect(mutate).toHaveBeenCalledWith(
    { id: `id-${key.split('-')[1]}`, expectedRevision, patch: { status } },
    expect.anything()
  );

beforeEach(() => {
  resetHarness();
  onOpen.mockReset();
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

describe('pointer drag', () => {
  test.each<IssueStatus>(['BACKLOG', 'IN_PROGRESS', 'DONE', 'CANCELED'])(
    'dropping a Todo card on %s saves that status against the revision on screen',
    async (status) => {
      await renderBoard();

      await dragTo('ENG-2', status);

      expect(mutate).toHaveBeenCalledTimes(1);
      moveSaved('ENG-2', status);
    }
  );

  test('a drop back on its own column or a press that barely moves saves nothing', async () => {
    await renderBoard();

    await dragTo('ENG-2', 'TODO');
    await drag(card('ENG-2'), [
      { x: 210, y: 70 },
      { x: 211, y: 71 },
    ]);

    expect(mutate).not.toHaveBeenCalled();
  });
});

describe('keyboard', () => {
  test('Space picks a card up, Right carries it a column over and Space drops it', async () => {
    await renderBoard();

    await press(card('ENG-2'), ' ');
    expect(card('ENG-2').hasAttribute('data-moving')).toBe(true);
    await press(card('ENG-2'), 'ArrowRight');
    expect(columnOf('ENG-2')).toBe('IN_PROGRESS');
    expect(mutate).not.toHaveBeenCalled();
    await press(card('ENG-2'), ' ');

    moveSaved('ENG-2', 'IN_PROGRESS');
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
    mutate.mockImplementationOnce((_input, options) =>
      options.onError(conflictError(winner()))
    );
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
    moveSaved('ENG-2', 'IN_PROGRESS', 5);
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
});
