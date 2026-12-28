// Checks model/CanvasSync.tla and the real outbox with tla-ts, runs the rest of the client code on random steps, and
// says when the model may no longer describe the code. Usage: see SKILL.md.
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { driftedCode, millisecondsOf, recordCoverage } from './coverage.mjs';

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(skill, '../../..');
const work = join(root, '.verify/canvas-sync');
const tla = join(root, 'node_modules/tla/dist/cli.js');
/** The promises of model/CanvasSync.tla. */
const RULES = {
  NoSavedEditIsMissing:
    'A connected tab that is caught up has every saved edit.',
  NoEditShowsBeforeItsBase:
    'No screen shows an edit before the edits it was typed on.',
  NoEditSavesBeforeItsBase:
    'The database never holds an edit without the edits it was typed on.',
  NoTypedEditIsDropped:
    'While its tab is open, a typed edit is saved or waiting to be sent.',
  ANewOpeningGetsEverything:
    'Someone who opens the canvas now gets every saved edit.',
};
/** The promises of model/outbox.tla.ts. */
const OUTBOX_RULES = {
  NoEditSavesBeforeItsBase: RULES.NoEditSavesBeforeItsBase,
  EveryTypedEditIsSaved:
    'Once the network answers again, every typed edit gets saved.',
};

const base = {
  tabs: 2,
  compactors: 1,
  edits: 2,
  time: 2,
  drops: 1,
  faults: [],
};
const retention = 2;
const stale =
  millisecondsOf('CHECKPOINT_STALE_MS') <= millisecondsOf('YJS_RETENTION_MS')
    ? retention
    : retention + 1;

/** Each run bounds one part of the protocol, because all of it at once has too many states. */
const runs = {
  'reconnects while rows are folded and pruned': base,
  'two compactions at once': { ...base, tabs: 1, compactors: 2 },
  'two reconnects during one catch-up': {
    ...base,
    edits: 1,
    drops: 2,
    time: 3,
  },
  'a tab that leaves and opens again': {
    ...base,
    tabs: 1,
    faults: ['tabs leave'],
  },
  'saving from two tabs': {
    ...base,
    compactors: 0,
    edits: 3,
    time: 0,
    drops: 0,
    faults: ['page hides', 'sends fail', 'large edits'],
  },
  'saving from one tab, four edits': {
    ...base,
    tabs: 1,
    compactors: 0,
    edits: 4,
    time: 0,
    drops: 0,
    faults: ['page hides', 'sends fail', 'large edits', 'tabs leave'],
  },
};

/** Each guard the code has, and a run that must fail without it. */
const broken = {
  'append skips the lock': { ...base, time: 0, drops: 0 },
  'fold writes over another fold': {
    ...base,
    tabs: 1,
    compactors: 2,
    drops: 0,
  },
  'the prune clock starts before the fold commits': {
    ...base,
    edits: 1,
    time: 3,
    drops: 0,
  },
  'updates show while the checkpoint is read': base,
  'a reconnect reads no checkpoint': { ...base, edits: 1 },
  'a second reconnect keeps the first answer': { ...base, edits: 1, drops: 2 },
  'the opening is dated when it arrives': { ...base, edits: 1, drops: 0 },
  'the opening is trusted for longer than rows are kept': {
    ...base,
    edits: 1,
    drops: 0,
    stale: retention + 1,
  },
  'a page hide sends only the newest edits': {
    ...base,
    tabs: 1,
    compactors: 0,
    time: 0,
    drops: 0,
    faults: ['page hides'],
  },
  'any answer clears the queue head': {
    ...base,
    tabs: 1,
    compactors: 0,
    time: 0,
    drops: 0,
    faults: ['page hides'],
  },
  'batches go out together': {
    ...base,
    tabs: 1,
    compactors: 0,
    time: 0,
    drops: 0,
    faults: ['large edits'],
  },
};

/** Bounds for the real outbox. Each run leaves something out, because the real code is slower to search than a model. */
const outboxRuns = {
  'three edits and a failed request': { edits: 3, failures: 1 },
  'three edits and a page hide': { edits: 3, hides: 1 },
  'two edits and two failed requests': { edits: 2, failures: 2 },
  'two edits, a failure and a closed tab': { edits: 2, failures: 1, closes: 1 },
  'two edits and one of each': { edits: 2, failures: 1, hides: 1, closes: 1 },
};

/** Each guard in `yjs-outbox.ts`: the code that holds it, the code without it, and a run that must fail then. */
const brokenOutbox = {
  'a page hide sends only the newest edits': {
    from: 'let batch = queue[0];',
    to: 'let batch = queue[queue.length - 1];',
    run: { edits: 3, hides: 1 },
  },
  'any answer clears the queue head': {
    from: 'if (queue[0] === batch) queue.shift();',
    to: 'queue.shift();',
    run: { edits: 3, hides: 1 },
  },
  'an answered batch stays in the queue': {
    from: 'if (queue[0] === batch) queue.shift();',
    to: '',
    run: { edits: 2 },
  },
  'batches go out together': {
    from: 'sending = true;',
    to: 'sending = true; for (const next of queue.slice(1)) void send(next, { keepalive: false }).catch(() => undefined);',
    run: { edits: 3 },
  },
  'the parts of a large edit go out in the wrong order': {
    from: 'for (const part of parts) {',
    to: 'for (const part of parts.reverse()) {',
    run: { edits: 1, failures: 0 },
  },
  'a failed batch is not sent again': {
    from: 'retryTimer = setTimeout(sendHead, retryDelay(failures));',
    to: '',
    run: { edits: 1, failures: 1 },
  },
  'closing drops what is not sent yet': {
    from: 'if (queue.length === 0) stop();\n      else sendHead();',
    to: 'stop();',
    run: { edits: 2, closes: 1 },
  },
};

const names = (letter, count) =>
  Array.from({ length: count }, (_, i) => `${letter}${i + 1}`).join(', ');

const config = (run, guard) => `SPECIFICATION Spec
CONSTANTS
  Tabs = {${names('tab', run.tabs)}}
  Compactors = {${names('compactor', run.compactors)}}
  MaxEdits = ${run.edits}
  MaxTime = ${run.time}
  MaxDrops = ${run.drops}
  Retention = ${retention}
  Stale = ${run.stale ?? stale}
  Faults = {${run.faults.map((fault) => `"${fault}"`).join(', ')}}
  Nobody = Nobody
  Broken = "${guard}"
SYMMETRY Symmetry
CHECK_DEADLOCK FALSE
INVARIANTS ${Object.keys(RULES).join(' ')}
`;

/** The vitest test that drives the real provider and outbox. Each call starts at its own seed. */
function runSteps(part, runsEach) {
  const vitest = join(root, 'apps/client/node_modules/vitest/vitest.mjs');
  const test = 'src/features/canvases/lib/__tests__/canvas-sync-steps.test.ts';
  return new Promise((done) => {
    const child = spawn(process.execPath, [vitest, 'run', test], {
      cwd: join(root, 'apps/client'),
      env: {
        ...process.env,
        NO_COLOR: '1',
        CANVAS_SYNC_RUNS: runsEach,
        CANVAS_SYNC_SEED: part * runsEach + 1,
      },
    });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) =>
      done({ steps: true, failed: code !== 0, output })
    );
  });
}

/** An empty folder for one run. A failed run leaves its model and its output there. */
function runFolder(kind, name) {
  const dir = join(work, kind, name.replaceAll(/\W+/g, '-'));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function runTla(dir, file, rules) {
  const args = [tla, file, '-noTE', '-workers', '2'];
  const { code, output } = await new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: dir });
    let text = '';
    child.stdout.on('data', (data) => (text += data));
    child.stderr.on('data', (data) => (text += data));
    child.on('close', (status) => done({ code: status, output: text }));
  });
  writeFileSync(join(dir, 'tla.out'), output);
  const rule = output.match(
    /(?:Invariant|Temporal property) (\w+) (?:is|was) violated/
  )?.[1];
  const states = output.match(
    /([\d,]+) distinct states found, 0 states left on queue\.\s+The depth/
  )?.[1];
  // tla-ts exits with 0 when it leaves out an action it cannot call, so that run checked less than it seems.
  const skipped = output.match(/^tla-ts (?:calls|checks) .*/m)?.[0];
  const finished = code === 0 ? states && !rule : rule in rules;
  if (skipped || !finished)
    throw new Error(
      `tla-ts did not finish a check (exit ${code}). ${skipped ?? ''} Read ${join(dir, 'tla.out')}`
    );
  return { dir, rule, rules, states, output };
}

async function checkProtocol(name, run, guard) {
  const dir = runFolder('protocol', name);
  copyFileSync(
    join(skill, 'model/CanvasSync.tla'),
    join(dir, 'CanvasSync.tla')
  );
  writeFileSync(join(dir, 'CanvasSync.cfg'), config(run, guard));
  return { name, ...(await runTla(dir, 'CanvasSync.tla', RULES)) };
}

const outboxFile = join(
  root,
  'apps/client/src/features/canvases/lib/yjs-outbox.ts'
);
const maxBytes = readFileSync(
  join(root, 'packages/contract/src/schemas/canvases.ts'),
  'utf8'
).match(/CANVAS_YJS_UPDATE_MAX_BYTES = ([\d_ *]+);/)[1];

/** Checks a copy of the real outbox, with one guard taken out when `from` is given. */
async function checkOutbox(name, run, { from, to } = {}) {
  const dir = runFolder(from ? 'broken-outbox' : 'outbox', name);
  cpSync(join(skill, 'model'), dir, { recursive: true });
  const code = readFileSync(outboxFile, 'utf8').replaceAll('\r\n', '\n');
  if (from !== undefined && code.split(from).length !== 2)
    return { name, missing: true };
  writeFileSync(
    join(dir, 'yjs-outbox.ts'),
    from === undefined ? code : code.replace(from, () => to)
  );
  const { edits, failures = 0, hides = 0, closes = 0 } = run;
  writeFileSync(
    join(dir, 'bounds.ts'),
    `export const MAX_EDITS: number = ${edits};
export const MAX_FAILURES: number = ${failures};
export const MAX_HIDES: number = ${hides};
export const MAX_CLOSES: number = ${closes};
export const CANVAS_YJS_UPDATE_MAX_BYTES: number = ${maxBytes};
export const maxCanvasYjsUpdateBytes = () => CANVAS_YJS_UPDATE_MAX_BYTES;
`
  );
  return { name, ...(await runTla(dir, 'outbox.tla.ts', OUTBOX_RULES)) };
}

/** Reads one TLA+ value that tla-ts printed. */
function parse(text) {
  let at = 0;
  const skip = () => (at += text.slice(at).match(/^\s*/)[0].length);
  const take = (token) => (
    skip(),
    text.startsWith(token, at) && ((at += token.length), true)
  );
  const list = (end, item) => {
    const items = [];
    while (!take(end)) (items.push(item()), take(','));
    return items;
  };
  const value = () => {
    if (take('<<')) return list('>>', value);
    if (take('{')) return { set: list('}', value) };
    if (take('['))
      return Object.fromEntries(
        list(']', () => [word(), (take('|->'), value())])
      );
    if (take('(')) {
      const pairs = [];
      while (!take(')'))
        (pairs.push([word(), (take(':>'), value())]), take('@@'));
      return Object.fromEntries(pairs);
    }
    if (take('"')) return text.slice(at, (at = text.indexOf('"', at) + 1) - 1);
    return word();
  };
  const word = () => (
    skip(),
    text
      .slice(at)
      .match(/^[\w-]+/)[0]
      .replace(/.*/, (w) => ((at += w.length), w))
  );
  return value();
}

const show = (value) => {
  if (Array.isArray(value)) return `[${value.map(show).join(', ')}]`;
  if (value?.set) return `{${value.set.map(show).join(', ')}}`;
  if (typeof value !== 'object') return String(value);
  return `(${Object.entries(value)
    .filter(([, v]) => !v?.function)
    .map(([key, v]) => `${key} ${show(v)}`)
    .join(', ')})`;
};

const changes = (before, after, path = '') =>
  Object.keys(after).flatMap((key) => {
    const [a, b] = [before?.[key], after[key]];
    if (JSON.stringify(a) === JSON.stringify(b)) return [];
    const plain = (v) => typeof v !== 'object' || Array.isArray(v) || v.set;
    return plain(b) || plain(a)
      ? [`${path}${key} = ${show(b)}`]
      : changes(a, b, `${path}${key}.`);
  });

/** The shortest path tla-ts found, one line per step: the action, then every value it changed. */
function steps(output) {
  let before;
  return output
    .split(/^State \d+: /m)
    .slice(1)
    .map((block, i) => {
      const action = block.match(/^<(.+?)(?: line .*)?>/)?.[1];
      if (!action) return `  ${String(i).padStart(2)}. Nothing more happens.`;
      const state = Object.fromEntries(
        block
          .split(/^\/\\ /m)
          .slice(1)
          .map((line) => {
            const [, name, value] = line.match(/^(\w+) = ([\s\S]*?)(?:\n\n|$)/);
            return [name, parse(value)];
          })
      );
      const line =
        i === 0
          ? 'A new canvas'
          : `${action}: ${changes(before, state).join('; ')}`;
      before = state;
      return `  ${String(i).padStart(2)}. ${line}`;
    });
}

async function pool(jobs, size) {
  const results = [];
  const next = async () => {
    while (jobs.length > 0) results.push(await jobs.shift()());
  };
  await Promise.all(Array.from({ length: size }, next));
  return results;
}

const args = process.argv.slice(2);
if (args.includes('--accept')) {
  recordCoverage();
  process.exit(0);
}

if (!existsSync(tla))
  throw new Error('tla-ts is not installed. Run pnpm install.');
const drifted = driftedCode();
const PARTS = 3;
const RUNS_EACH = 400;
const entries = Object.entries;
const jobs = [
  ...entries(outboxRuns)
    .reverse()
    .map(([name, run]) => async () => ({
      ...(await checkOutbox(name, run)),
      section: 'outbox',
    })),
  ...entries(runs).map(([name, run]) => async () => ({
    ...(await checkProtocol(name, run, 'nothing')),
    section: 'protocol',
  })),
  ...Array.from(
    { length: PARTS },
    (_, part) => () => runSteps(part, RUNS_EACH)
  ),
  ...entries(brokenOutbox).map(([name, guard]) => async () => ({
    ...(await checkOutbox(name, guard.run, guard)),
    section: 'broken outbox',
  })),
  ...entries(broken).map(([name, run]) => async () => ({
    ...(await checkProtocol(name, run, name)),
    section: 'broken protocol',
  })),
];
const results = await pool(jobs, 6);

let failed = false;
const played = results.filter((result) => result.steps);
const brokenPlay = played.find((result) => result.failed);
console.log(
  brokenPlay
    ? `The real client code broke a promise:\n${brokenPlay.output}`
    : `The real client code keeps every promise on the known paths and on ${PARTS * RUNS_EACH} random runs.`
);
if (brokenPlay) failed = true;

const sectionOf = (name) => results.filter(({ section }) => section === name);

function reportRuns(title, section) {
  console.log(`\n${title}`);
  for (const { name, rule, rules, states, output, dir } of sectionOf(section)) {
    if (!rule) {
      console.log(`  ok    ${name} (${states} states)`);
      continue;
    }
    failed = true;
    console.log(
      `  FAIL  ${name}\n\n  ${rule}: ${rules[rule]}\n${steps(output).join('\n')}\n  Model and output: ${dir}\n`
    );
  }
}

function reportBroken(title, section) {
  console.log(`\n${title}`);
  for (const { name, rule, output, missing } of sectionOf(section)) {
    if (missing) {
      failed = true;
      console.log(
        `  NOT FOUND  ${name}: yjs-outbox.ts no longer has the code that brokenOutbox in check.mjs quotes.`
      );
      continue;
    }
    console.log(rule ? `  fails ${name} (${rule})` : `  STILL PASSES  ${name}`);
    if (!rule) failed = true;
    if (rule && args.includes('--traces'))
      console.log(steps(output).join('\n'));
  }
}

reportRuns('The real outbox, in every order of steps:', 'outbox');
reportRuns('The whole protocol, as modelled:', 'protocol');
reportBroken(
  'Each guard removed from the real outbox, which must fail:',
  'broken outbox'
);
reportBroken(
  'Each guard removed from the model, which must fail:',
  'broken protocol'
);
if (stale > retention) {
  console.log(
    '\nCHECKPOINT_STALE_MS is longer than YJS_RETENTION_MS, so the model ran with a tab that trusts pruned rows.'
  );
}
if (drifted.length > 0) {
  console.log(
    '\nThis code changed since the model was last confirmed, so the results above may not describe it:'
  );
  for (const { file, name, models } of drifted)
    console.log(`  ${file} ${name}\n    The model has it as ${models}.`);
}
process.exitCode = failed ? 1 : drifted.length > 0 ? 3 : 0;
