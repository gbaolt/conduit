const HOLD_MS = 250;
const TOLERANCE_PX = 5;

/**
 * Starts a touch drag only after the finger rests for 250ms, so a swipe over a draggable item still scrolls.
 * Once it starts, the page stops scrolling and the long-press menu stays shut until the finger lifts.
 */
export function holdToDrag(
  down: PointerEvent,
  start: (down: PointerEvent) => void
) {
  const view = (down.target as Node).ownerDocument?.defaultView ?? window;
  const timer = view.setTimeout(begin, HOLD_MS);

  const listen = (
    listeners: Partial<Record<string, (event: Event) => void>>,
    options?: AddEventListenerOptions
  ) => {
    for (const [name, listener] of Object.entries(listeners))
      view.addEventListener(name, listener!, { capture: true, ...options });
    return () => {
      for (const [name, listener] of Object.entries(listeners))
        view.removeEventListener(name, listener!, { capture: true });
    };
  };

  const ours = (event: Event) =>
    (event as PointerEvent).pointerId === down.pointerId;
  const abandon = () => {
    view.clearTimeout(timer);
    stopWaiting();
  };
  const stopWaiting = listen({
    pointermove: (event) => {
      const { clientX, clientY } = event as PointerEvent;
      if (
        ours(event) &&
        Math.hypot(clientX - down.clientX, clientY - down.clientY) >
          TOLERANCE_PX
      )
        abandon();
    },
    pointerup: (event) => ours(event) && abandon(),
    pointercancel: (event) => ours(event) && abandon(),
  });

  function begin() {
    stopWaiting();
    const block = (event: Event) => event.preventDefault();
    const blockWindow = listen(
      { touchmove: block, contextmenu: block },
      { passive: false }
    );
    // Touch events stay with the pressed element after it leaves the page, as a card does when a drag moves
    // it to another list, and from there they never reach the window, so the browser would scroll instead.
    const pressed = down.target as Node;
    pressed.addEventListener('touchmove', block, { passive: false });
    const stopBlocking = () => {
      blockWindow();
      pressed.removeEventListener('touchmove', block);
    };
    const release = listen({
      pointerup: (event) => ours(event) && end(),
      pointercancel: (event) => ours(event) && end(),
    });
    function end() {
      release();
      // The long-press menu opens on the lift in some browsers, so it stays blocked past it.
      view.setTimeout(stopBlocking);
    }
    start(down);
  }

  return abandon;
}
