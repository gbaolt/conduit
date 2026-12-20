import type { Issue } from '@conduit/contract';
import { describe, expect, test } from 'vitest';

import {
  boardColumns,
  issueColumns,
  issueCommandOf,
  patchField,
} from '../issue-commands';

const press = (key: string, extra: Partial<KeyboardEvent> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...extra,
});

describe('issueCommandOf', () => {
  test('maps S, P, A and L to their fields, in either case', () => {
    expect(issueCommandOf(press('s'), 'list')).toEqual({
      type: 'edit',
      field: 'status',
    });
    expect(issueCommandOf(press('P'), 'board')).toEqual({
      type: 'edit',
      field: 'priority',
    });
    expect(issueCommandOf(press('a'), 'list')).toEqual({
      type: 'edit',
      field: 'assignee',
    });
    expect(issueCommandOf(press('l'), 'list')).toEqual({
      type: 'edit',
      field: 'labels',
    });
  });

  test('arrows walk rows in a list and columns on a board', () => {
    expect(issueCommandOf(press('ArrowDown'), 'list')).toEqual({
      type: 'focus',
      direction: 'next',
    });
    expect(issueCommandOf(press('ArrowDown'), 'board')).toEqual({
      type: 'focus',
      direction: 'down',
    });
    expect(issueCommandOf(press('ArrowLeft'), 'list')).toBeNull();
    expect(issueCommandOf(press('ArrowRight'), 'board')).toEqual({
      type: 'focus',
      direction: 'right',
    });
    expect(issueCommandOf(press('j'), 'board')).toEqual({
      type: 'focus',
      direction: 'next',
    });
    expect(issueCommandOf(press('k'), 'list')).toEqual({
      type: 'focus',
      direction: 'previous',
    });
    expect(issueCommandOf(press('Enter'), 'list')).toEqual({ type: 'open' });
  });

  test.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing'])(
    'a press with %s is never a command',
    (flag) => {
      expect(issueCommandOf(press('s', { [flag]: true }), 'list')).toBeNull();
      expect(issueCommandOf(press('j', { [flag]: true }), 'board')).toBeNull();
    }
  );

  test('other keys are not commands', () => {
    expect(issueCommandOf(press('x'), 'list')).toBeNull();
    expect(issueCommandOf(press(' '), 'board')).toBeNull();
  });
});

test('issueColumns keeps all five statuses, empty ones included, in workflow order', () => {
  const columns = issueColumns([
    { key: 'ENG-1', status: 'DONE' },
    { key: 'ENG-2', status: 'TODO' },
    { key: 'ENG-3', status: 'DONE' },
  ] as Issue[]);

  expect(Object.keys(columns)).toEqual([...boardColumns]);
  expect(columns).toEqual({
    BACKLOG: [],
    TODO: ['ENG-2'],
    IN_PROGRESS: [],
    DONE: ['ENG-1', 'ENG-3'],
    CANCELED: [],
  });
});

test('patchField names the field a save changes', () => {
  expect(patchField({ status: 'DONE' })).toBe('status');
  expect(patchField({ assigneeId: null })).toBe('assignee');
  expect(patchField({ labels: [] })).toBe('labels');
  expect(patchField({ title: 'x' })).toBeNull();
});
