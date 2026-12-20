import type { RoomTabKey } from '@conduit/contract';
import { describe, expect, it } from 'vitest';

import {
  activeRoomTabKey,
  moveRoomTab,
  roomTabFocusTarget,
  roomTabStop,
} from '../room-tab-keys';

const keys: RoomTabKey[] = [
  'messages',
  'link:l',
  'files',
  'canvas:c',
  'folder:f',
];

describe('roomTabFocusTarget', () => {
  it('moves through every tab in strip order, folders and links included', () => {
    const visited: RoomTabKey[] = ['messages'];
    for (let i = 0; i < keys.length - 1; i++) {
      visited.push(roomTabFocusTarget(keys, visited.at(-1)!, 'ArrowRight')!);
    }
    expect(visited).toEqual(keys);
  });

  it('wraps at both ends', () => {
    expect(roomTabFocusTarget(keys, 'folder:f', 'ArrowRight')).toBe('messages');
    expect(roomTabFocusTarget(keys, 'messages', 'ArrowLeft')).toBe('folder:f');
  });

  it('jumps to the first and last tab with Home and End', () => {
    expect(roomTabFocusTarget(keys, 'files', 'Home')).toBe('messages');
    expect(roomTabFocusTarget(keys, 'files', 'End')).toBe('folder:f');
  });

  it('ignores other keys and tabs not in the strip', () => {
    expect(roomTabFocusTarget(keys, 'files', 'Enter')).toBeNull();
    expect(roomTabFocusTarget(keys, 'link:gone', 'ArrowRight')).toBeNull();
  });
});

describe('moveRoomTab', () => {
  const movable = keys.slice(1);

  it('swaps the tab with its neighbour', () => {
    expect(moveRoomTab(movable, 'files', -1)).toEqual([
      'files',
      'link:l',
      'canvas:c',
      'folder:f',
    ]);
    expect(moveRoomTab(movable, 'files', 1)).toEqual([
      'link:l',
      'canvas:c',
      'files',
      'folder:f',
    ]);
  });

  it('stops at the ends and never moves Messages', () => {
    expect(moveRoomTab(movable, 'link:l', -1)).toBeNull();
    expect(moveRoomTab(movable, 'folder:f', 1)).toBeNull();
    expect(moveRoomTab(movable, 'messages', 1)).toBeNull();
  });
});

describe('roomTabStop', () => {
  it('is the open tab by default', () => {
    expect(roomTabStop(keys, 'canvas:c', null)).toBe('canvas:c');
  });

  it('follows focus while the same tab stays open', () => {
    const focus = { key: 'folder:f' as const, active: 'canvas:c' as const };
    expect(roomTabStop(keys, 'canvas:c', focus)).toBe('folder:f');
    expect(roomTabStop(keys, 'files', focus)).toBe('files');
  });

  it('falls back to the first tab when the open tab is not in the strip', () => {
    expect(roomTabStop(keys, 'canvas:filed', null)).toBe('messages');
  });
});

describe('activeRoomTabKey', () => {
  it('maps ?tab= values to strip keys', () => {
    expect(activeRoomTabKey('messages')).toBe('messages');
    expect(activeRoomTabKey('issues')).toBe('issues');
    expect(activeRoomTabKey('files')).toBe('files');
    expect(activeRoomTabKey('abc')).toBe('canvas:abc');
  });
});
