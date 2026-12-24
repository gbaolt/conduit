// Runs the real `createYjsOutbox` through every order of typing, timers, requests, failures, page hides and closing.
// `scripts/check.mjs` copies `yjs-outbox.ts` next to this file. Only the network, the timers, the window and Yjs are
// stand-ins. An edit is two numbers, one for each half, in the order they are typed. An edit too large for one batch goes
// out as two.
import { MAX_CLOSES, MAX_EDITS, MAX_FAILURES, MAX_HIDES } from './bounds';
import { type Doc, type Update, update } from './stand-ins/yjs';
import { createYjsOutbox } from './yjs-outbox';

type Slot = 0 | 1 | 2 | 3;
type Request = {
  edits: number[];
  stored: boolean;
  /** Null once the browser gave up on the request, which can still reach the server. */
  settle: ((stored: boolean) => void) | null;
};

let typed = 0;
let failures = 0;
let hides = 0;
let closes = 0;
let batches = 0;
let saved: number[] = [];
let requests: Request[] = [];
let timers: { id: number; run: () => void }[] = [];
let listener: ((update: Update, origin: string) => void) | null = null;
let onHide: (() => void) | null = null;

Object.assign(globalThis, {
  setTimeout: (run: () => void) => {
    let id = 1;
    while (timers.some((timer) => timer.id === id)) id += 1;
    timers.push({ id, run });
    return id;
  },
  clearTimeout: (id?: number) => {
    timers = timers.filter((timer) => timer.id !== id);
  },
  window: {
    addEventListener: (type: string, run: () => void) => {
      if (type === 'pagehide') onHide = run;
    },
    removeEventListener: (type: string) => {
      if (type === 'pagehide') onHide = null;
    },
  },
});
Object.defineProperty(globalThis, 'crypto', {
  value: {
    randomUUID: () => {
      batches += 1;
      return `batch ${batches}`;
    },
  },
});

const drop = (request: Request) => {
  requests = requests.filter((other) => other !== request);
};

const doc: Doc = {
  on: (_type, run) => {
    listener = run;
  },
  off: () => {
    listener = null;
  },
};

const outbox = createYjsOutbox({
  doc,
  remoteOrigin: 'remote',
  send: (batch) =>
    new Promise((resolve, reject) => {
      requests.push({
        edits: (batch.update as Update).edits,
        stored: false,
        settle: (stored) =>
          stored ? resolve('sent') : reject(new Error('The network failed.')),
      });
    }),
  onStatus: () => {},
  onSeedRejected: () => {},
  onRefused: () => {},
});

/** Two edits of the second size do not fit in one batch. One of the third size does not fit either. */
export const types = (size: 1 | 200_000 | 400_000) => {
  if (typed >= MAX_EDITS || !listener) return;
  typed += 1;
  listener(update(size, [2 * typed - 1, 2 * typed]), 'editor');
};

/** @fair */
export const timerFires = (slot: 0 | 1) => {
  const timer = timers[slot];
  if (!timer) return;
  timers = timers.filter((other) => other !== timer);
  timer.run();
};

/** @fair */
export const requestIsStored = (slot: Slot) => {
  const request = requests[slot];
  if (!request || request.stored) return;
  saved = [...new Set([...saved, ...request.edits])].sort();
  request.stored = true;
  if (!request.settle) drop(request);
};

/** @fair */
export const answerArrives = (slot: Slot) => {
  const request = requests[slot];
  if (!request?.stored || !request.settle) return;
  drop(request);
  request.settle(true);
};

/** The browser gets no answer. The request is lost, or it still reaches the server later, or it already did. */
export const requestFails = (slot: Slot, lost: boolean) => {
  const request = requests[slot];
  if (!request?.settle || failures >= MAX_FAILURES) return;
  if (request.stored && lost) return;
  failures += 1;
  const { settle } = request;
  request.settle = null;
  if (request.stored || lost) drop(request);
  settle(false);
};

export const pageHides = () => {
  if (!onHide || hides >= MAX_HIDES) return;
  hides += 1;
  onHide();
};

export const tabCloses = () => {
  if (closes >= MAX_CLOSES) return;
  closes += 1;
  outbox.close();
};

export const NoEditSavesBeforeItsBase = () =>
  saved.every((edit) => edit === 1 || saved.includes(edit - 1));

/** @alwaysEventually */
export const EveryTypedEditIsSaved = () => saved.length === 2 * typed;

/** Says that the slots above reach every request and every timer. */
export const NothingIsOutOfReach = () =>
  requests.length <= 4 && timers.length <= 2;
