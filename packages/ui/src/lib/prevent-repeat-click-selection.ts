import type { MouseEvent } from 'react';

/**
 * An `onMouseDown` that stops a double or triple click from selecting a trigger's text. CSS alone is not
 * enough: a browser extension can override `user-select`. A first click keeps its default, which moves focus.
 */
export function preventRepeatClickSelection(event: MouseEvent) {
  if (event.detail > 1) event.preventDefault();
}
