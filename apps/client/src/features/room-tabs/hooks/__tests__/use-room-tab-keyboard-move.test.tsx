// @vitest-environment jsdom
import type { RoomTabKey } from '@conduit/contract';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRoomTabKeyboardMove } from '../use-room-tab-keyboard-move';

const movable: RoomTabKey[] = ['files', 'link:l', 'folder:f'];

/** A save whose promise each test settles by hand. */
function deferredSave() {
  const settles: Array<() => void> = [];
  const save = vi.fn(
    (_order: RoomTabKey[]) =>
      new Promise<void>((resolve) => {
        settles.push(resolve);
      })
  );
  const settle = async (index: number) => {
    await act(async () => {
      settles[index]!();
      await Promise.resolve();
    });
  };
  return { save, settle };
}

describe('useRoomTabKeyboardMove', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows each quick press at once and saves the run as one order', () => {
    const { save } = deferredSave();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('files', 1));
    act(() => result.current.move('files', 1));
    expect(result.current.order).toEqual(['link:l', 'folder:f', 'files']);
    expect(save).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(400));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual(['link:l', 'folder:f', 'files']);
  });

  it('goes back to the saved order once the save settles', async () => {
    const { save, settle } = deferredSave();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('link:l', -1));
    act(() => vi.advanceTimersByTime(400));
    await settle(0);
    expect(result.current.order).toBeNull();
  });

  it('keeps a press made while a save is in flight', async () => {
    const { save, settle } = deferredSave();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('link:l', -1));
    act(() => vi.advanceTimersByTime(400));
    act(() => result.current.move('folder:f', -1));
    await settle(0);
    expect(result.current.order).toEqual(['link:l', 'folder:f', 'files']);
  });

  it('ignores a move past the end', () => {
    const { save } = deferredSave();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('files', -1));
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.order).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('drops a waiting run when cancelled, so a drag keeps its own order', () => {
    const { save } = deferredSave();
    const { result } = renderHook(() => useRoomTabKeyboardMove(movable, save));

    act(() => result.current.move('files', 1));
    act(() => result.current.cancel());
    expect(result.current.order).toBeNull();

    act(() => vi.advanceTimersByTime(400));
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps a tab added during a run and saves it with the moves', () => {
    const { save } = deferredSave();
    const { result, rerender } = renderHook(
      ({ tabs }) => useRoomTabKeyboardMove(tabs, save),
      { initialProps: { tabs: movable } }
    );

    act(() => result.current.move('files', 1));
    rerender({ tabs: [...movable, 'link:new'] });
    expect(result.current.order).toEqual([
      'link:l',
      'files',
      'folder:f',
      'link:new',
    ]);

    act(() => vi.advanceTimersByTime(400));
    expect(save.mock.calls[0]![0]).toEqual([
      'link:l',
      'files',
      'folder:f',
      'link:new',
    ]);
  });

  it('drops a run when the viewer loses tab editing before it saves', () => {
    const { save } = deferredSave();
    const { result, rerender } = renderHook(
      ({ tabs }: { tabs: RoomTabKey[] | null }) =>
        useRoomTabKeyboardMove(tabs, save),
      { initialProps: { tabs: movable as RoomTabKey[] | null } }
    );

    act(() => result.current.move('files', 1));
    rerender({ tabs: null });
    act(() => vi.advanceTimersByTime(400));
    rerender({ tabs: movable });
    expect(result.current.order).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
