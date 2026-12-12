// @vitest-environment jsdom
import type { RoomTabKey } from '@conduit/contract';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRoomTabKeyboardMove } from '../use-room-tab-keyboard-move';

const movable: RoomTabKey[] = ['files', 'link:l', 'folder:f'];

describe('useRoomTabKeyboardMove', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows each quick press at once and saves the run as one order', () => {
    const save = vi.fn();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('files', 1));
    act(() => result.current.move('files', 1));
    expect(result.current.order).toEqual(['link:l', 'folder:f', 'files']);
    expect(save).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(400));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual(['link:l', 'folder:f', 'files']);
  });

  it('goes back to the saved order once the save settles', () => {
    const save = vi.fn();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('link:l', -1));
    act(() => vi.advanceTimersByTime(400));
    act(() => save.mock.calls[0]![1]());
    expect(result.current.order).toBeNull();
  });

  it('keeps a press made while a save is in flight', () => {
    const save = vi.fn();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('link:l', -1));
    act(() => vi.advanceTimersByTime(400));
    act(() => result.current.move('folder:f', -1));
    act(() => save.mock.calls[0]![1]());
    expect(result.current.order).toEqual(['link:l', 'folder:f', 'files']);
  });

  it('ignores a move past the end', () => {
    const save = vi.fn();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('files', -1));
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.order).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
