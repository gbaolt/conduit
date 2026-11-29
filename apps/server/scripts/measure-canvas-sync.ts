import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  CanvasDocumentSchema,
  CanvasYjsCheckpointSchema,
  type LiveStream,
  SealedStreamSchema,
  SessionOutputSchema,
} from '@conduit/contract';
import { createRealtimeClient } from '@neon/realtime/client';
import { neon } from '@neondatabase/serverless';

import { createCanvasSyncWriters } from '../src/realtime/testing/canvas-sync-writers';

const INTERVAL_MS = 50;
const DEFAULT_DURATION_MS = 6 * 60_000;
const COMPACTION_WINDOW_MS = 5 * 60_000;
const P95_LIMIT_MS = 150;
const ARRIVAL_GRACE_MS = 10_000;
const RENEWAL_MARGIN_MS = 10_000;

type UpdateRow = { id: string; clientId: string; update: Uint8Array };

function setting(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Set ${name}.`);
  return value;
}

const apiUrl = setting('API_URL').replace(/\/$/, '');
const durationMs = Number(
  setting('DURATION_MS', DEFAULT_DURATION_MS.toString())
);
if (!Number.isSafeInteger(durationMs) || durationMs <= 0) {
  throw new Error('DURATION_MS must be a positive integer.');
}
const sql = neon(setting('DATABASE_URL'));

async function request(
  cookie: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
) {
  const response = await fetch(apiUrl + path, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new Error(`${method} ${path} returned ${response.status}.`);
  return response;
}

function percentile(sorted: number[], percent: number) {
  return sorted[Math.ceil((percent / 100) * sorted.length) - 1] ?? Infinity;
}

async function compactionsOf(canvasId: string) {
  const [canvas] =
    await sql`SELECT "yjsCompactions" FROM "Canvas" WHERE "id" = ${canvasId}`;
  const count: unknown = canvas?.yjsCompactions;
  if (typeof count !== 'number') {
    throw new Error('Set DATABASE_URL to the database used by API_URL.');
  }
  return count;
}

async function main() {
  console.log(`API host: ${new URL(apiUrl).host}`);
  const owner = setting('COOKIE');
  const cookies = [owner, setting('COOKIE_2'), setting('COOKIE_3')] as const;
  const sessions = await Promise.all(
    cookies.map(async (cookie) =>
      SessionOutputSchema.parse(
        await (await request(cookie, 'GET', '/users/session')).json()
      )
    )
  );
  const ownerSession = sessions[0];
  const workspaceId = ownerSession?.session.activeOrganizationId;
  const userIds = sessions.flatMap((session) =>
    session ? [session.user.id] : []
  );
  if (
    !workspaceId ||
    !ownerSession ||
    sessions.some(
      (session) => session?.session.activeOrganizationId !== workspaceId
    ) ||
    new Set(userIds).size !== cookies.length
  ) {
    throw new Error(
      'Use three different signed-in users in the same active workspace.'
    );
  }

  const run = randomUUID();
  const title = `Canvas sync probe ${run}`;
  try {
    const canvas = CanvasDocumentSchema.parse(
      await (await request(owner, 'POST', '/canvases', { title })).json()
    );
    const canvasPath = `/canvases/${encodeURIComponent(canvas.id)}`;
    console.log(`Scratch canvas ${canvas.id}`);
    await measure({ canvasId: canvas.id, canvasPath, cookies, userIds, run });
  } finally {
    await sql`
      DELETE FROM "Canvas"
      WHERE "organizationId" = ${workspaceId}
        AND "createdById" = ${ownerSession.user.id}
        AND "title" = ${title}
    `;
  }
}

async function measure({
  canvasId,
  canvasPath,
  cookies: [owner, ...otherCookies],
  userIds,
  run,
}: {
  canvasId: string;
  canvasPath: string;
  cookies: readonly [string, ...string[]];
  userIds: string[];
  run: string;
}) {
  const initialCompactions = await compactionsOf(canvasId);
  await request(owner, 'POST', canvasPath + '/members', {
    userIds: userIds.slice(1),
    role: 'editor',
  });
  const { yjsWatermark } = CanvasYjsCheckpointSchema.parse(
    await (await request(owner, 'GET', canvasPath + '/yjs')).json()
  );
  const stream = {
    kind: 'canvasYjs',
    canvasId,
    after: yjsWatermark,
  } satisfies LiveStream;
  const seal = async () =>
    SealedStreamSchema.parse(
      await (await request(owner, 'POST', '/realtime/seal', { stream })).json()
    );
  const sealed = await seal();
  const client = createRealtimeClient({ url: sealed.url });
  const subscription = client.subscribe<UpdateRow>(sealed, {
    materialize: false,
  });
  const pendingArrivals = new Map<string, number[]>();
  const latencies: number[] = [];
  let sentBatches = 0;
  let sentEdits = 0;
  let failures = 0;
  let renewals = 0;
  let renewal: Promise<void> | undefined;
  let renewalError: unknown;

  const writers = createCanvasSyncWriters(
    [owner, ...otherCookies].map(
      (cookie) =>
        async ({ clientId, update, editTimes }) => {
          const encoded = Buffer.from(update).toString('base64');
          const batchId = `${run}-${sentBatches++}`;
          sentEdits += editTimes.length;
          pendingArrivals.set(`${clientId}:${encoded}`, editTimes);
          try {
            await request(cookie, 'POST', canvasPath + '/yjs', {
              clientId,
              batchId,
              update: encoded,
            });
          } catch (error) {
            if (++failures === 1) console.error(error);
          }
        }
    ),
    INTERVAL_MS
  );

  function record(row: UpdateRow, arrivedAt: number) {
    // The stream carries update bytes rather than the batch ID.
    const key = `${row.clientId}:${Buffer.from(row.update).toString('base64')}`;
    const editTimes = pendingArrivals.get(key);
    if (!editTimes) return;
    pendingArrivals.delete(key);
    for (const madeAt of editTimes) latencies.push(arrivedAt - madeAt);
  }

  const initialRows = new Promise<void>((resolve) => {
    subscription.onUpdate((update) => {
      const arrivedAt = performance.now();
      if (update.type === 'rows') {
        for (const { row } of update.rows) record(row, arrivedAt);
        resolve();
      } else {
        for (const change of update.changes) {
          if (change.type === 'upsert') record(change.row, arrivedAt);
        }
      }
    });
  });

  try {
    await Promise.race([
      initialRows,
      sleep(15_000, undefined, { ref: false }).then(() => {
        throw new Error('The initial canvas rows did not arrive.');
      }),
    ]);
    let nextRenewal = Math.min(
      Date.now() + durationMs / 2,
      sealed.expiresAt - RENEWAL_MARGIN_MS
    );
    const startedAt = performance.now();

    for (let elapsed = 0; elapsed < durationMs; elapsed += INTERVAL_MS) {
      await sleep(Math.max(0, startedAt + elapsed - performance.now()));
      if (renewalError) throw renewalError;
      if (!renewal && Date.now() >= nextRenewal) {
        renewal = seal()
          .then(async (replacement) => {
            await subscription.renew(replacement);
            renewals++;
            nextRenewal = replacement.expiresAt - RENEWAL_MARGIN_MS;
          })
          .catch((error: unknown) => {
            renewalError = error;
          })
          .finally(() => {
            renewal = undefined;
          });
      }

      for (const writer of writers) {
        writer.edit('x', performance.now());
        writer.flush(startedAt + elapsed);
      }
    }

    while (writers.some((writer) => writer.hasWork())) {
      await sleep(INTERVAL_MS);
      for (const writer of writers) writer.flush(performance.now());
    }
    await renewal;
    if (renewalError) throw renewalError;
    const deadline = performance.now() + ARRIVAL_GRACE_MS;
    while (pendingArrivals.size && performance.now() < deadline) {
      await sleep(INTERVAL_MS);
    }
  } finally {
    await Promise.all([renewal, ...writers.map((writer) => writer.close())]);
    subscription.unsubscribe();
    client.close();
  }

  const missing = sentEdits - latencies.length;
  const sorted = latencies.sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const p99 = percentile(sorted, 99);
  const compactions = (await compactionsOf(canvasId)) - initialCompactions;
  console.log(
    `p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms p99=${p99.toFixed(1)}ms missing=${missing}`
  );
  console.log(
    `sentEdits=${sentEdits} sentBatches=${sentBatches} requestFailures=${failures} renewals=${renewals} compactions=${compactions}`
  );
  if (
    p95 >= P95_LIMIT_MS ||
    missing ||
    failures ||
    !renewals ||
    (durationMs >= COMPACTION_WINDOW_MS + ARRIVAL_GRACE_MS && !compactions)
  )
    process.exitCode = 1;
}

await main();
process.exit();
