import { createAuroraRenderer } from './pixel-aurora-render';

// A dissolve, not an entrance: the canvas's first frame is the static CSS frame under it, redrawn on the cell grid.
const FADE_MS = 400;

type Driver = {
  resize: (width: number, height: number) => void;
  stop: () => void;
};

/** Fades the canvas in over the static frame. It sets the end value first, so the fade always runs from 0. */
function reveal(canvas: HTMLCanvasElement) {
  canvas.style.opacity = '1';
  canvas.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: FADE_MS,
    easing: 'ease-in-out',
  });
}

/**
 * Draws in a worker, off the busy main thread. The worker posts once its first frame, at t = 0, is drawn. The
 * placeholder canvas takes the worker's bitmap size with each frame, so a resize never stretches a stale frame.
 */
function startWorker(canvas: HTMLCanvasElement, host: HTMLElement): Driver {
  const worker = new Worker(
    new URL('./pixel-aurora.worker.ts', import.meta.url)
  );
  const offscreen = canvas.transferControlToOffscreen();

  worker.addEventListener('message', () => reveal(canvas), { once: true });
  worker.postMessage(
    {
      type: 'init',
      canvas: offscreen,
      width: host.clientWidth,
      height: host.clientHeight,
    },
    [offscreen]
  );

  return {
    resize: (width, height) =>
      worker.postMessage({ type: 'resize', width, height }),
    stop: () => worker.terminate(),
  };
}

/** The same aurora on the main thread, for browsers without OffscreenCanvas. */
function startMainThread(
  canvas: HTMLCanvasElement,
  host: HTMLElement
): Driver | null {
  const renderer = createAuroraRenderer(canvas);
  if (!renderer) return null;

  const epoch = performance.now();
  const elapsed = (now: number) => Math.max(0, (now - epoch) / 1000);
  let frame = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    renderer.draw(elapsed(now));
  };

  renderer.resize(host.clientWidth, host.clientHeight);
  renderer.draw(0);
  reveal(canvas);
  frame = requestAnimationFrame(tick);

  return {
    resize: (width, height) => {
      renderer.resize(width, height);
      renderer.draw(elapsed(performance.now()));
    },
    stop: () => cancelAnimationFrame(frame),
  };
}

/** Runs the animated aurora in `host`, over its static CSS frame. Returns the stop. */
export function startAurora(host: HTMLElement) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.opacity = '0';
  host.appendChild(canvas);

  const driver =
    typeof Worker !== 'undefined' &&
    typeof canvas.transferControlToOffscreen === 'function'
      ? startWorker(canvas, host)
      : startMainThread(canvas, host);
  if (!driver) {
    canvas.remove();
    return () => {};
  }

  const observer = new ResizeObserver(() =>
    driver.resize(host.clientWidth, host.clientHeight)
  );
  observer.observe(host);

  return () => {
    observer.disconnect();
    driver.stop();
    canvas.remove();
  };
}
