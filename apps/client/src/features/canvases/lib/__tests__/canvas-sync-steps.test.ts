// @vitest-environment jsdom
/* eslint-disable turbo/no-undeclared-env-vars -- check.mjs sets these and runs vitest itself, not through turbo. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  applyUpdate,
  decodeStateVector,
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
  mergeUpdates,
} from 'yjs';

import type { RawLiveUpdate } from '@/services/messages/live';

import { createNeonYjsProvider } from '../neon-yjs-provider';

/**
 * Runs the real provider and outbox through the steps of the TLA+ model in `.agents/skills/verify-canvas-sync`,
 * in random order, and checks the promises the model proves. The database here does what the model's does.
 *
 * `CANVAS_SYNC_STEPS="tab1 opens, tab1 types, ..."` runs those steps instead, such as a path that the model gives.
 * `CANVAS_SYNC_RUNS` and `CANVAS_SYNC_SEED` set how many random runs there are and where they start.
 */
const RETENTION_MS = 5 * 60_000;
const RUNS = Number(process.env.CANVAS_SYNC_RUNS ?? 150);
const FIRST_SEED = Number(process.env.CANVAS_SYNC_SEED ?? 1);
const STEPS_PER_RUN = 60;
const TABS = ['tab1', 'tab2'] as const;

type TabName = (typeof TABS)[number];
type Batch = { batchId: string; update: Uint8Array };
type Row = Batch & { id: number };
type Request = Batch & { tab: TabName };

const fromBase64 = (text: string) =>
  new Uint8Array(Buffer.from(text, 'base64'));
const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** What `append_canvas_yjs`, `compactCanvasYjs` and `pruneCanvasYjs` do to one canvas. */
function createDatabase() {
  let nextId = 1;
  const committed = new Set<string>();
  let saving: Row[] = [];
  let log: Row[] = [];
  let folded: Uint8Array | null = null;
  let watermark = 0;
  let prune: { through: number; at: number } | null = null;
  return {
    takeId({ batchId, update }: Batch) {
      if ([...saving, ...log].some((row) => row.batchId === batchId)) return;
      saving.push({ id: nextId++, batchId, update });
    },
    commit() {
      const row = saving[0];
      saving = saving.slice(1);
      if (row) {
        log.push(row);
        committed.add(row.batchId);
      }
      return row;
    },
    hasCommitted: (batchId: string) => committed.has(batchId),
    /** A fold cannot take its lock while an append holds one. */
    fold() {
      const rows = log.filter((row) => row.id > watermark);
      if (saving.length > 0 || rows.length === 0) return false;
      const updates = rows.map((row) => row.update);
      folded = mergeUpdates(folded ? [folded, ...updates] : updates);
      watermark = rows.at(-1)!.id;
      prune ??= { through: watermark, at: Date.now() + RETENTION_MS };
      return true;
    },
    prune() {
      if (!prune || Date.now() < prune.at) return false;
      const { through } = prune;
      log = log.filter((row) => row.id > through);
      prune =
        watermark > through
          ? { through: watermark, at: Date.now() + RETENTION_MS }
          : null;
      return true;
    },
    checkpoint: () => ({
      yjsState: folded && toBase64(folded),
      yjsWatermark: String(watermark),
    }),
    rowsAfter: (id: number) => log.filter((row) => row.id > id),
    /** What someone who opens the canvas now gets. */
    open() {
      const doc = new Doc();
      if (folded) applyUpdate(doc, folded);
      for (const { update } of this.rowsAfter(watermark)) {
        applyUpdate(doc, update);
      }
      return doc;
    },
  };
}

const rowsMessage = (rows: Row[]): RawLiveUpdate => ({
  type: 'rows',
  rows: rows.map(({ id, update }) => ({
    rowId: String(id),
    row: { id: String(id), clientId: '1', update },
  })),
});

const clocksOf = (doc: Doc) => decodeStateVector(encodeStateVector(doc));
const lacksBase = ({ store }: Doc) =>
  store.pendingStructs !== null || store.pendingDs !== null;
const covers = (doc: Doc, clocks: Map<number, number>) => {
  const own = clocksOf(doc);
  return [...clocks].every(
    ([client, clock]) => (own.get(client) ?? 0) >= clock
  );
};

function createWorld() {
  const database = createDatabase();
  const saved = new Map<number, number>();
  let requests: Request[] = [];
  const tabs = new Map<TabName, ReturnType<typeof openTab>>();
  let clientId = 100;

  function openTab(name: TabName) {
    const doc = new Doc();
    doc.clientID = ++clientId;
    const problems: unknown[] = [];
    let reads: { answer: (() => void) | null; read: () => void }[] = [];
    let sends: {
      succeed: (() => void) | null;
      fail: () => void;
      id: string;
    }[] = [];
    let stream: {
      after: number;
      live: boolean;
      waiting: RawLiveUpdate[];
      onStatus: (status: 'live' | 'offline') => void;
      onUpdate: (update: RawLiveUpdate) => void;
    } | null = null;
    let synced = false;
    const provider = createNeonYjsProvider({
      canvasId: 'c1',
      doc,
      canWrite: true,
      api: {
        openYjs: () =>
          new Promise((resolve) => {
            const entry: (typeof reads)[number] = {
              answer: null,
              read: () => {
                const checkpoint = database.checkpoint();
                entry.answer = () => resolve(checkpoint);
              },
            };
            reads.push(entry);
          }),
        appendYjs: ({ batchId, update }) => {
          requests.push({ tab: name, batchId, update: fromBase64(update) });
          return new Promise((resolve, reject) => {
            sends.push({
              id: batchId,
              succeed: null,
              fail: () => reject(new Error('offline')),
            });
            sends.at(-1)!.succeed = () => resolve(undefined);
          });
        },
        setAwareness: async () => undefined,
        clearAwareness: async () => undefined,
      },
      openStream: ({ stream: { kind, ...query }, onStatus, onUpdate }) => {
        if (kind !== 'canvasYjs' || !('after' in query)) return () => undefined;
        const after = Number(query.after);
        stream = { after, live: false, waiting: [], onStatus, onUpdate };
        return () => {
          stream = null;
        };
      },
      onSeedRejected: () => problems.push('seed rejected'),
      onDenied: (reason) => problems.push(reason),
      onEditorError: (error) => problems.push(error),
    });
    provider.on('sync', () => {
      synced = true;
    });
    provider.connect();

    return {
      doc,
      problems,
      get synced() {
        return synced;
      },
      type(random: number) {
        const text = doc.getText('t');
        doc.transact(() => {
          const at = Math.floor(random * (text.length + 1));
          if (text.length > at) text.delete(at, 1);
          text.insert(at, 'ab');
        });
      },
      readCheckpoint() {
        const entry = reads.find(({ answer }) => !answer);
        entry?.read();
        return Boolean(entry);
      },
      answerCheckpoint() {
        const entry = reads.find(({ answer }) => answer);
        reads = reads.filter((other) => other !== entry);
        entry?.answer?.();
        return Boolean(entry);
      },
      subscribe() {
        if (!stream || stream.live) return false;
        stream.live = true;
        stream.waiting = [rowsMessage(database.rowsAfter(stream.after))];
        stream.onStatus('live');
        return true;
      },
      drop() {
        if (!stream?.live) return false;
        stream.live = false;
        stream.waiting = [];
        stream.onStatus('offline');
        return true;
      },
      push(row: Row) {
        if (!stream?.live || row.id <= stream.after) return;
        stream.waiting.push({
          type: 'changes',
          changes: [{ type: 'upsert', rowId: String(row.id), row: { ...row } }],
          batch: { txids: [String(row.id)] },
        });
      },
      deliver() {
        const message = stream?.waiting.shift();
        if (message) stream!.onUpdate(message);
        return Boolean(message);
      },
      answerSend(ok: boolean) {
        const send = sends.find(({ id }) => !ok || database.hasCommitted(id));
        sends = sends.filter((entry) => entry !== send);
        if (ok) send?.succeed?.();
        else send?.fail();
        return Boolean(send);
      },
      /** It is connected and caught up, and it lacks a saved edit that is not on the way to it either. */
      missesSavedEdit() {
        if (!synced || provider.getStatus() !== 'connected') return false;
        if (stream?.waiting.some(({ type }) => type === 'rows')) return false;
        const shown = new Doc();
        applyUpdate(shown, encodeStateAsUpdate(doc));
        for (const message of stream?.waiting ?? []) {
          if (message.type === 'rows') continue;
          for (const change of message.changes) {
            if (change.type !== 'upsert') continue;
            applyUpdate(shown, change.row.update as Uint8Array);
          }
        }
        return !covers(shown, saved);
      },
      leave() {
        provider.disconnect();
      },
    };
  }

  /** Requests can reach the database in any order. */
  const takeId = (request: Request | undefined) => {
    requests = requests.filter((other) => other !== request);
    if (request) database.takeId(request);
    return Boolean(request);
  };

  const withTab =
    (
      act: (tab: ReturnType<typeof openTab>, random: number) => boolean | void
    ) =>
    (name: TabName, random: number) => {
      const tab = tabs.get(name);
      return tab ? act(tab, random) !== false : false;
    };

  /** One entry for each kind of step in the model. Each returns false when it cannot happen now. */
  const steps = {
    opens: (name: TabName) => {
      if (tabs.has(name)) return false;
      tabs.set(name, openTab(name));
      return true;
    },
    types: withTab((tab, random) => {
      if (!tab.synced) return false;
      tab.type(random);
    }),
    'waits while its checkpoint is read': withTab((tab) =>
      tab.readCheckpoint()
    ),
    'gets its checkpoint': withTab((tab) => tab.answerCheckpoint()),
    subscribes: withTab((tab) => tab.subscribe()),
    'loses its connection': withTab((tab) => tab.drop()),
    'gets an update': withTab((tab) => tab.deliver()),
    'has a save confirmed': withTab((tab) => tab.answerSend(true)),
    'has a save fail': withTab((tab) => tab.answerSend(false)),
    leaves: withTab((tab) => {
      tab.leave();
      tabs.forEach((other, name) => other === tab && tabs.delete(name));
    }),
  };
  const shared = {
    'the oldest request takes its id': () => takeId(requests[0]),
    'the newest request takes its id': () => takeId(requests.at(-1)),
    'the append commits': () => {
      const row = database.commit();
      if (!row) return false;
      for (const tab of tabs.values()) tab.push(row);
      for (const [client, clock] of clocksOf(database.open())) {
        saved.set(client, Math.max(clock, saved.get(client) ?? 0));
      }
      return true;
    },
    'rows are folded': () => database.fold(),
    'rows are pruned': () => database.prune(),
    'half the retention time passes': async () => {
      await vi.advanceTimersByTimeAsync(RETENTION_MS / 2);
      return true;
    },
    'a second passes': async () => {
      await vi.advanceTimersByTimeAsync(1000);
      return true;
    },
    'the page hides': () => {
      window.dispatchEvent(new Event('pagehide'));
      return true;
    },
  };

  const names = [
    ...TABS.flatMap((tab) =>
      Object.keys(steps).map((step) => `${tab} ${step}`)
    ),
    ...Object.keys(shared),
  ];

  return {
    names,
    tabs,
    async run(name: string, random: number) {
      const tab = TABS.find((one) => name.startsWith(`${one} `));
      const done = tab
        ? steps[name.slice(tab.length + 1) as keyof typeof steps](tab, random)
        : await shared[name as keyof typeof shared]();
      if (done) await vi.advanceTimersByTimeAsync(0);
      return done;
    },
    /** The promise that is broken now, in the model's name for it. */
    broken() {
      const now = database.open();
      if (lacksBase(now)) return 'NoEditSavesBeforeItsBase';
      if (!covers(now, saved)) return 'ANewOpeningGetsEverything';
      for (const [name, tab] of tabs) {
        if (tab.problems.length > 0) return `${name}: ${tab.problems[0]}`;
        if (lacksBase(tab.doc)) return 'NoEditShowsBeforeItsBase';
        if (tab.missesSavedEdit()) return 'NoSavedEditIsMissing';
      }
      return null;
    },
    /** Everything in flight arrives and nothing fails. Every open tab must then show the same edits. */
    async settle() {
      for (let quiet = 0; quiet < 3; ) {
        let busy = false;
        for (const name of names) {
          if (
            /opens|types|loses|fail|leaves|passes|hides|folded|pruned/.test(
              name
            )
          ) {
            continue;
          }
          while (await this.run(name, 0)) busy = true;
        }
        await this.run('a second passes', 0);
        await vi.advanceTimersByTimeAsync(5000);
        quiet = busy ? 0 : quiet + 1;
      }
      const stored = database.open();
      for (const { doc } of tabs.values()) {
        if (!covers(stored, clocksOf(doc))) return 'NoTypedEditIsDropped';
      }
      return this.broken();
    },
  };
}

/** Steps that set a tab back are rare, or no run would get far. */
const RARE = /loses|fail|leaves|hides|second/;

type Step = { name: string; random: number };

async function play(next: (names: string[], i: number) => Step | undefined) {
  const world = createWorld();
  const taken: Step[] = [];
  let problem: string | null = null;
  for (let i = 0; !problem && taken.length < STEPS_PER_RUN; i++) {
    const step = next(world.names, i);
    if (!step) break;
    if (await world.run(step.name, step.random)) taken.push(step);
    problem = world.broken();
  }
  problem ??= await world.settle();
  for (const tab of world.tabs.values()) tab.leave();
  vi.clearAllTimers();
  return { problem, taken };
}

/** Drops every step the problem happens without. */
async function shorten(steps: Step[], problem: string) {
  let shortest = steps;
  for (let i = shortest.length - 1; i >= 0; i--) {
    const without = shortest.filter((_, at) => at !== i);
    const { problem: still } = await play((_, at) => without[at]);
    if (still === problem) shortest = without;
  }
  return shortest;
}

function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function follow(names: string[]) {
  const steps = names.map((name) => ({ name, random: 0 }));
  const { problem, taken } = await play((_, i) => steps[i]);
  expect(problem).toBeNull();
  expect(taken).toEqual(steps);
}

const opens = (tab: TabName) => [
  `${tab} opens`,
  `${tab} waits while its checkpoint is read`,
  `${tab} gets its checkpoint`,
  `${tab} subscribes`,
  `${tab} gets an update`,
];
const types = (tab: TabName) => [
  `${tab} types`,
  'the oldest request takes its id',
  'the append commits',
];
const PRUNED = [
  'rows are folded',
  'half the retention time passes',
  'half the retention time passes',
  'rows are pruned',
];

/** The paths on which the model breaks a promise once one guard is gone. */
const PATHS = {
  'nothing shows while the checkpoint is read': [
    ...opens('tab1'),
    'tab2 opens',
    'tab2 waits while its checkpoint is read',
    ...types('tab1'),
    ...PRUNED,
    'tab1 has a save confirmed',
    ...types('tab1'),
    'tab2 gets its checkpoint',
    'tab2 subscribes',
    'tab2 gets an update',
  ],
  'a reconnect reads the checkpoint': [
    ...opens('tab1'),
    ...opens('tab2'),
    'tab2 loses its connection',
    ...types('tab1'),
    ...PRUNED,
    'tab2 subscribes',
    'tab2 gets an update',
  ],
  'a second reconnect reads the checkpoint again': [
    ...opens('tab1'),
    ...opens('tab2'),
    'tab2 loses its connection',
    'tab2 subscribes',
    'tab2 gets an update',
    'tab2 waits while its checkpoint is read',
    'tab2 loses its connection',
    ...types('tab1'),
    ...PRUNED,
    'tab2 subscribes',
    'tab2 gets an update',
    'tab2 gets its checkpoint',
  ],
  'an opening is as old as its request': [
    ...opens('tab1'),
    'tab2 opens',
    'tab2 waits while its checkpoint is read',
    ...types('tab1'),
    ...PRUNED,
    'tab2 gets its checkpoint',
    'tab2 subscribes',
    'tab2 gets an update',
  ],
  'a page hide sends the oldest edits too': [
    ...opens('tab1'),
    'tab1 types',
    'tab1 types',
    'the page hides',
    'the newest request takes its id',
    'the append commits',
  ],
  'an answer clears only its own batch': [
    ...opens('tab1'),
    'tab1 types',
    'tab1 types',
    'the page hides',
    'the oldest request takes its id',
    'the append commits',
    'tab1 has a save confirmed',
    'tab1 types',
    'the newest request takes its id',
    'the append commits',
  ],
  'one batch goes out at a time': [
    ...opens('tab1'),
    'tab1 types',
    'tab1 types',
    'the newest request takes its id',
    'the append commits',
  ],
};

const given = process.env.CANVAS_SYNC_STEPS;

it.runIf(given)('keeps every promise on the given steps', () =>
  follow(given!.split(',').map((name) => name.trim()))
);

it.skipIf(given).each(Object.entries(PATHS))('%s', (_, steps) => follow(steps));

it.skipIf(given)(
  'keeps every promise of the sync model on random steps',
  async () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) {
      const random = createRandom(seed);
      // Every run has its own odds, so some runs reach what no fixed odds would.
      let choices: string[] | undefined;
      const { problem, taken } = await play((names) => {
        choices ??= names.flatMap((name) => {
          const weight = RARE.test(name) ? random() ** 3 * 8 : random() * 12;
          return Array<string>(1 + Math.floor(weight)).fill(name);
        });
        return {
          name: choices[Math.floor(random() * choices.length)]!,
          random: random(),
        };
      });
      if (!problem) continue;
      const steps = await shorten(taken, problem);
      expect.fail(
        `${problem} broke on seed ${seed}:\n${steps.map(({ name }, i) => `  ${i + 1}. ${name}`).join('\n')}`
      );
    }
  },
  60_000
);
