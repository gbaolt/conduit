import { describe, expect, it } from 'vitest';

import { roomTabCan, roomTabRows, roomTabTitle } from '../room-tab-rows';
import { canvas, folder, link, tabsState } from './fixtures';

describe('roomTabRows', () => {
  it('lists Messages first, then the saved order, then new tabs', () => {
    const rows = roomTabRows(
      tabsState({
        layout: { order: ['folder:f1', 'files', 'canvas:c1'], hidden: [] },
        folders: [folder('f1')],
        bookmarks: [link('l1')],
      }),
      [canvas('c1'), canvas('c2')]
    );

    expect(rows.map((row) => row.key)).toEqual([
      'messages',
      'folder:f1',
      'files',
      'canvas:c1',
      'canvas:c2',
      'link:l1',
    ]);
  });

  it('leaves out canvases and links that sit inside a folder', () => {
    const rows = roomTabRows(
      tabsState({
        folders: [folder('f1')],
        bookmarks: [
          link('filed-canvas', {
            kind: 'canvas',
            folderId: 'f1',
            canvasId: 'c1',
          }),
          link('filed-link', { folderId: 'f1' }),
        ],
      }),
      [canvas('c1')]
    );

    expect(rows.map((row) => row.key)).toEqual([
      'messages',
      'files',
      'folder:f1',
    ]);
  });

  it('drops saved keys whose canvas, folder or link is gone, and keeps hidden flags', () => {
    const rows = roomTabRows(
      tabsState({
        layout: {
          order: ['canvas:gone', 'files', 'link:l1'],
          hidden: ['files', 'link:l1'],
        },
        bookmarks: [link('l1')],
      }),
      []
    );

    expect(rows.map(({ key, hidden }) => ({ key, hidden }))).toEqual([
      { key: 'messages', hidden: false },
      { key: 'files', hidden: true },
      { key: 'link:l1', hidden: true },
    ]);
  });

  it('names each tab', () => {
    const rows = roomTabRows(
      tabsState({ folders: [folder('f1', 'Specs')], bookmarks: [link('l1')] }),
      [canvas('c1', { title: '  ' })]
    );

    expect(rows.map(roomTabTitle)).toEqual([
      'Messages',
      'Files & links',
      'Untitled',
      'Specs',
      'Link l1',
    ]);
  });
});

describe('roomTabCan', () => {
  const rows = roomTabRows(
    tabsState({ folders: [folder('f1')], bookmarks: [link('l1')] }),
    [
      canvas('mine'),
      canvas('theirs', {
        access: {
          edit: true,
          comment: true,
          manageSharing: false,
          delete: false,
        },
      }),
    ]
  );
  const row = (key: string) => {
    const found = rows.find((each) => each.key === key);
    if (!found) throw new Error(`No row ${key}`);
    return found;
  };

  it('keeps Messages in place, shown and undeletable', () => {
    expect(roomTabCan.move(row('messages'))).toBe(false);
    expect(roomTabCan.hide(row('messages'))).toBe(false);
    expect(roomTabCan.delete(row('messages'))).toBe(false);
  });

  it('lets Files & links be hidden and moved but not deleted', () => {
    expect(roomTabCan.move(row('files'))).toBe(true);
    expect(roomTabCan.hide(row('files'))).toBe(true);
    expect(roomTabCan.delete(row('files'))).toBe(false);
  });

  it('deletes folders, links, and canvases the viewer may delete', () => {
    expect(roomTabCan.delete(row('folder:f1'))).toBe(true);
    expect(roomTabCan.delete(row('link:l1'))).toBe(true);
    expect(roomTabCan.delete(row('canvas:mine'))).toBe(true);
    expect(roomTabCan.delete(row('canvas:theirs'))).toBe(false);
  });
});

describe('roomTabRows with Issues', () => {
  const state = tabsState({
    issuePrefix: 'ENG',
    layout: { order: ['messages', 'issues', 'files'], hidden: [] },
  });

  it('shows Issues in a channel with a prefix, in its saved place', () => {
    const rows = roomTabRows(state, [], 'channel');

    expect(rows.map((row) => row.key)).toEqual(['messages', 'issues', 'files']);
    expect(rows[1]).toMatchObject({ kind: 'issues', prefix: 'ENG' });
    expect(roomTabTitle(rows[1]!)).toBe('Issues');
    expect(roomTabCan.move(rows[1]!)).toBe(true);
    expect(roomTabCan.delete(rows[1]!)).toBe(false);
  });

  it('leaves Issues out of a DM, a room whose kind is unknown, and a channel without a prefix', () => {
    expect(roomTabRows(state, [], 'dm').map((row) => row.key)).toEqual([
      'messages',
      'files',
    ]);
    expect(roomTabRows(state, []).map((row) => row.key)).toEqual([
      'messages',
      'files',
    ]);
    expect(
      roomTabRows({ ...state, issuePrefix: null }, [], 'channel').map(
        (row) => row.key
      )
    ).toEqual(['messages', 'files']);
  });
});
