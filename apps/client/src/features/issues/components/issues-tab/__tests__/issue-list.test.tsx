// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { IssueList } from '../issue-list';
import {
  card,
  focusedKey,
  issue,
  mutate,
  press,
  renderWith,
  resetHarness,
  settle,
  state,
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

/** The workspace form: no `canEdit`, so access is read for the issue a command targets. */
const renderList = (canEdit?: boolean) =>
  renderWith((issues) => (
    <IssueList
      issues={issues}
      selectedKey={null}
      onOpen={onOpen}
      canEdit={canEdit}
    />
  ));

const saved = (patch: object) =>
  expect(mutate).toHaveBeenCalledWith({
    id: 'id-2',
    expectedRevision: 3,
    patch,
  });

beforeEach(() => {
  resetHarness();
  onOpen.mockReset();
});
afterEach(cleanup);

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
