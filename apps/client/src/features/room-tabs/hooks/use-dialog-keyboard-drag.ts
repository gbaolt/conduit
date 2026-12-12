import type { DragStartEvent } from '@dnd-kit/core';
import { useEffect, useRef, useState } from 'react';

/**
 * The keys dnd-kit's keyboard sensor reads while a row is picked up, for drop, cancel, and move.
 * Tab also drops, but the dialog does not stop it, so it reaches the document without help.
 */
const DRAG_KEYS = new Set([
  'Space',
  'Enter',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/**
 * Lets a keyboard drag work inside a dialog. dnd-kit's keyboard sensor reads keys on the document, but a base-ui
 * dialog stops arrow keys at its popup and closes on Escape. While a row is picked up by keyboard, the list stops
 * those keys and hands the document a copy that carries only the key's `code`. dnd-kit reads `code`, and the
 * dialog reads `key`, so the copy moves or drops the row and the dialog ignores it.
 *
 * Spread the returned handlers onto `Sortable` and put `ref` on an element that holds the list.
 */
export function useDialogKeyboardDrag<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const list = ref.current;
    if (!active || !list) return;
    const forward = (event: KeyboardEvent) => {
      if (!DRAG_KEYS.has(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      list.ownerDocument.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: event.code,
          bubbles: true,
          cancelable: true,
        })
      );
    };
    list.addEventListener('keydown', forward);
    return () => list.removeEventListener('keydown', forward);
  }, [active]);

  return {
    ref,
    onDragStart: (event: DragStartEvent) =>
      setActive(event.activatorEvent instanceof KeyboardEvent),
    onDragEnd: () => setActive(false),
    onDragCancel: () => setActive(false),
  };
}
