import { act, fireEvent } from '@testing-library/react';

type Point = { x: number; y: number };
type PointerType = 'mouse' | 'touch' | 'pen';

/** jsdom has no pointer capture and no hit testing, which ui-sdk's drags use. `hit` names what lies under a point. */
export function stubPointerApis(hit: (point: Point) => Element[] = () => []) {
  Element.prototype.setPointerCapture = function setPointerCapture() {};
  Element.prototype.releasePointerCapture = function releasePointerCapture() {};
  Element.prototype.hasPointerCapture = () => true;
  Element.prototype.scrollIntoView = function scrollIntoView() {};
  document.elementsFromPoint = (x, y) => hit({ x, y });
  document.elementFromPoint = (x, y) => hit({ x, y })[0] ?? null;
}

/** Waits for what a drag schedules on frames and timers. */
export const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function fire(
  el: Element,
  type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
  { x, y }: Point,
  pointerType: PointerType
) {
  return fireEvent[type](el, {
    pointerId: 1,
    pointerType,
    isPrimary: true,
    button: type === 'pointerMove' ? -1 : 0,
    buttons: type === 'pointerUp' || type === 'pointerCancel' ? 0 : 1,
    clientX: x,
    clientY: y,
  });
}

/** Presses `el` at the first point, moves through the rest and lets go at the last, like a hand would. */
export async function drag(
  el: Element,
  [start, ...path]: Point[],
  {
    pointerType = 'mouse',
    hold = 0,
    release = true,
  }: { pointerType?: PointerType; hold?: number; release?: boolean } = {}
) {
  fire(el, 'pointerDown', start!, pointerType);
  if (hold) await settle(hold);
  for (const point of path) {
    fire(el, 'pointerMove', point, pointerType);
    await settle();
  }
  if (!release) return;
  fire(el, 'pointerUp', path.at(-1) ?? start!, pointerType);
  await settle();
}

export const lift = async (el: Element, point: Point) => {
  fire(el, 'pointerUp', point, 'mouse');
  await settle();
};
