import { describe, expect, it } from 'vitest';

import {
  roomTabCan,
  roomTabLayoutOf,
  roomTabRows,
  roomTabTitle,
} from '../room-tab-rows';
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

describe('roomTabLayoutOf', () => {
  it('saves the rows in order with their hidden keys', () => {
    expect(
      roomTabLayoutOf([
        { key: 'messages', hidden: false },
        { key: 'link:l1', hidden: true },
        { key: 'files', hidden: false },
      ])
    ).toEqual({ order: ['messages', 'link:l1', 'files'], hidden: ['link:l1'] });
  });
});
