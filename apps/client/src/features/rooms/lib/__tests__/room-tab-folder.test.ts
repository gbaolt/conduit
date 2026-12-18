import { describe, expect, it } from 'vitest';

import {
  folderItemMoveTargets,
  folderItems,
  folderItemSubtitle,
  linkDomain,
} from '../room-tab-folder';
import { folder, link } from './fixtures';

describe('folderItems', () => {
  it('lists only the folder’s bookmarks, in their saved order', () => {
    const items = folderItems(
      [
        link('b', { folderId: 'f1', position: 1 }),
        link('top'),
        link('a', { folderId: 'f1', position: 0 }),
        link('other', { folderId: 'f2', position: 0 }),
      ],
      'f1'
    );
    expect(items.map((item) => item.id)).toEqual(['a', 'b']);
  });
});

describe('linkDomain', () => {
  it('shows the site without www', () => {
    expect(linkDomain('https://www.figma.com/file/abc?x=1')).toBe('figma.com');
  });

  it('shows the address itself when it does not parse', () => {
    expect(linkDomain('not a url')).toBe('not a url');
  });
});

describe('folderItemSubtitle', () => {
  const createdAt = new Date(2020, 2, 4);

  it('shows a link’s site', () => {
    expect(folderItemSubtitle(link('l', { url: 'https://docs.rs/x' }))).toBe(
      'docs.rs'
    );
  });

  it('shows who filed a canvas and when', () => {
    const item = link('c', {
      kind: 'canvas',
      url: null,
      canvasId: 'c1',
      createdBy: { id: 'u1', name: 'Ada' },
      createdAt,
    });
    expect(folderItemSubtitle(item)).toMatch(/^Shared by Ada on Mar 4, 2020$/);
  });

  it('shows only the date when its author is gone', () => {
    const item = link('f', { kind: 'file', url: null, createdAt });
    expect(folderItemSubtitle(item)).toBe('Shared on Mar 4, 2020');
  });
});

describe('folderItemMoveTargets', () => {
  const folders = [folder('f1', 'Docs'), folder('f2', 'Designs')];
  const filed = link('l', { folderId: 'f1' });

  it('offers its own tab and the other folders to a tab editor', () => {
    expect(folderItemMoveTargets(filed, folders, true)).toEqual([
      { folderId: null, label: 'Its own tab' },
      { folderId: 'f2', label: 'Designs' },
    ]);
  });

  it('offers only the other folders to a viewer who may not edit tabs', () => {
    expect(folderItemMoveTargets(filed, folders, false)).toEqual([
      { folderId: 'f2', label: 'Designs' },
    ]);
  });

  it('keeps a canvas inside folders', () => {
    const item = link('c', { kind: 'canvas', folderId: 'f1', canvasId: 'c1' });
    expect(folderItemMoveTargets(item, folders, true)).toEqual([
      { folderId: 'f2', label: 'Designs' },
    ]);
  });
});
