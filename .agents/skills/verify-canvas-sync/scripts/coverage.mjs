// Which code the model covers, and whether it changed since the model was last confirmed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(skill, '../../..');
const ts = createRequire(join(root, 'package.json'))('typescript');
const recordFile = join(skill, 'coverage.json');

const client = 'apps/client/src/features/canvases/lib';
const repository =
  'apps/server/src/canvases/infrastructure/prisma-canvases.repository.ts';
const provider = `${client}/neon-yjs-provider.ts`;

/** `append_canvas_yjs` lives in whichever migration defined it last. */
function appendMigration() {
  const folder = 'apps/server/database/migrations';
  const migrations = readdirSync(join(root, folder))
    .filter((name) => /^\d+_/.test(name))
    .sort((a, b) => parseInt(a) - parseInt(b))
    .map((name) => `${folder}/${name}/migration.sql`)
    .filter((file) =>
      /FUNCTION append_canvas_yjs/i.test(readFileSync(join(root, file), 'utf8'))
    );
  return migrations.at(-1);
}

const COVERED = [
  {
    file: appendMigration(),
    name: 'append_canvas_yjs',
    models: 'AppendTakesId and AppendCommits',
  },
  {
    file: 'apps/server/src/canvases/application/append-canvas-yjs.ts',
    name: 'appendCanvasYjs',
    models: 'AppendTakesId and CompactStarts',
  },
  {
    file: repository,
    name: 'compactCanvasYjs',
    models: 'CompactStarts, FoldLocks to FoldWrites, FoldSkips and ArmsPrune',
  },
  {
    file: repository,
    name: 'pruneCanvasYjs',
    models: 'PruneDeletes and PruneUnarms',
  },
  { file: repository, name: 'sweepYjsPrunes', models: 'CompactStarts' },
  {
    file: repository,
    name: 'findYjsCheckpoint',
    models: 'OpenReads and CatchUpReads',
  },
  { file: repository, name: 'YJS_RETENTION_MS', models: 'Retention' },
  {
    file: 'apps/server/src/realtime/application/live-streams.ts',
    name: "case 'canvasYjs'",
    models: 'RowsAfter and the stream in AppendCommits',
  },
  {
    file: 'apps/client/src/services/canvases/queries.ts',
    name: 'canvasYjsOpeningQuery',
    models: 'OpenAsks and OpenReads',
  },
  {
    file: 'apps/client/src/services/messages/live.ts',
    name: 'openSealedStream',
    models: 'ConnectionDrops and Resubscribes',
  },
  {
    file: 'apps/client/src/services/messages/live.ts',
    name: 'openRawLiveStream',
    models: 'Subscribes and StreamDelivers',
  },
  { file: provider, name: 'CHECKPOINT_STALE_MS', models: 'Stale' },
  {
    file: provider,
    name: 'startSession',
    models: 'Subscribes, StreamDelivers, CatchUpReads and CatchUpArrives',
  },
  {
    file: `${client}/canvas-remote-edits.ts`,
    name: 'apply',
    models: 'the doc in StreamDelivers and CatchUpArrives',
  },
  {
    file: `${client}/yjs-outbox.ts`,
    name: 'createYjsOutbox',
    models: 'Types to Leaves',
  },
];

/** The code without its comments and layout, so only a change in what it does counts. */
function codeOf({ file, name }) {
  const text = readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  if (file.endsWith('.sql')) {
    const body = text.match(
      new RegExp(`CREATE[^;]*FUNCTION ${name}[\\s\\S]*?\\$\\$;`, 'i')
    )[0];
    return body.replaceAll(/--.*$/gm, '').replaceAll(/\s+/g, ' ');
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const find = (node) => {
    if (ts.isCaseClause(node) && `case ${node.expression.getText()}` === name)
      return node;
    if (
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      (node.body || node.initializer)
    )
      return node;
    return ts.forEachChild(node, find);
  };
  const node = find(source);
  if (!node) return null;
  return ts
    .createPrinter({ removeComments: true })
    .printNode(ts.EmitHint.Unspecified, node, source);
}

const hashOf = (entry) => {
  const code = codeOf(entry);
  return code && createHash('sha256').update(code).digest('hex').slice(0, 16);
};

const keyOf = ({ file, name }) =>
  file.endsWith('.sql') ? name : `${file} ${name}`;

export function driftedCode() {
  const { code } = JSON.parse(readFileSync(recordFile, 'utf8'));
  return COVERED.filter((entry) => code[keyOf(entry)] !== hashOf(entry));
}

export function recordCoverage() {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = git('rev-parse', 'HEAD');
  const files = [...new Set(COVERED.map((entry) => entry.file))];
  const dirty = git('status', '--porcelain', '--', ...files) !== '';
  const code = Object.fromEntries(
    COVERED.map((entry) => [keyOf(entry), hashOf(entry)])
  );
  const missing = Object.keys(code).filter((key) => !code[key]);
  if (missing.length > 0)
    throw new Error(
      `Not found: ${missing.join(', ')}. Update COVERED in coverage.mjs.`
    );
  const record = {
    syncCommit: commit,
    ...(dirty && { plusUncommittedChanges: true }),
    code,
  };
  writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
  console.log(
    `The model is confirmed at ${commit.slice(0, 8)}${dirty ? ' plus uncommitted changes' : ''}.`
  );
}

/** The value of a `const NAME = 5 * 60_000;` in the covered code. */
export function millisecondsOf(name) {
  const entry = COVERED.find((covered) => covered.name === name);
  const value = codeOf(entry)?.split('=')[1]?.replace(/;$/, '').trim();
  if (!value || !/^[\d_*+\-() ]+$/.test(value))
    throw new Error(`Cannot read ${name} in ${entry.file}.`);
  return Function(`return ${value}`)();
}
