import {
  type AuroraRenderer,
  createAuroraRenderer,
} from './pixel-aurora-render';

type WorkerMessage =
  | {
      type: 'init';
      canvas: OffscreenCanvas;
      width: number;
      height: number;
    }
  | {
      type: 'resize';
      width: number;
      height: number;
    };

let renderer: AuroraRenderer | null = null;
// Anchored on the first frame this worker draws, so that frame is t = 0: the static CSS frame under the canvas.
let epochMs: number | null = null;
let frame = 0;
let announced = false;

function elapsed(now: number) {
  epochMs ??= now;
  return Math.max(0, (now - epochMs) / 1000);
}

function tick(now: number) {
  frame = requestAnimationFrame(tick);
  renderer?.draw(elapsed(now));
  if (announced) return;
  announced = true;
  self.postMessage({ type: 'ready' });
}

self.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
  const message = event.data;

  if (message.type === 'init') {
    cancelAnimationFrame(frame);
    renderer = createAuroraRenderer(message.canvas);
    if (!renderer) return;
    renderer.resize(message.width, message.height);
    frame = requestAnimationFrame(tick);
    return;
  }

  if (message.type === 'resize' && renderer) {
    renderer.resize(message.width, message.height);
    if (epochMs !== null) renderer.draw(elapsed(performance.now()));
  }
});
