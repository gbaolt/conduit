/**
 * After deploying N3, run this script without flags until it reports failed=0.
 * Run it with --sweep at least 65 minutes after the last import so old tokens have expired.
 * Rerun --sweep until remaining=0 and unknown=0 before landing N4.
 */
import '@/load-env';
import 'reflect-metadata';

import {
  importLiveblocksRoom,
  sweepLiveblocksRoom,
} from '@/canvases/application/import-liveblocks-room';
import { LiveblocksGateway } from '@/canvases/infrastructure/liveblocks.gateway';
import { PrismaCanvasesRepository } from '@/canvases/infrastructure/prisma-canvases.repository';
import { prisma } from '@/infrastructure/database/prisma.service';

const liveblocks = new LiveblocksGateway();
const repository = new PrismaCanvasesRepository(prisma);
const totals = { imported: 0, empty: 0, reseeded: 0, failed: 0 };
const sweepTotals = {
  missing: 0,
  deleted: 0,
  remaining: 0,
  unknown: 0,
  recoveredBytes: 0,
};
const args = process.argv.slice(2);
const sweep = args.length === 1 && args[0] === '--sweep';

try {
  if (args.length && !sweep)
    throw new Error('Expected no arguments or --sweep.');
  if (!liveblocks.enabled) throw new Error('Liveblocks is not configured.');

  let after: string | undefined;
  for (;;) {
    const canvases = await prisma.canvas.findMany({
      where: {
        deletedAt: null,
        ...(sweep
          ? { yjsImportedAt: { not: null } }
          : {
              OR: [
                { yjsImportedAt: null },
                { yjsImportStartedAt: { not: null } },
              ],
            }),
        id: { gt: after },
      },
      select: { id: true, organizationId: true },
      orderBy: { id: 'asc' },
      take: 100,
    });
    const last = canvases.at(-1);
    if (!last) break;
    after = last.id;

    for (const canvas of canvases) {
      if (sweep) {
        await sweepCanvas(canvas);
        continue;
      }
      try {
        const result = await importLiveblocksRoom(
          repository,
          liveblocks,
          canvas
        );
        if (result === 'importing') {
          console.error(
            `Canvas ${canvas.id} is being imported. Rerun to check it.`
          );
          totals.failed++;
        } else {
          totals[result]++;
        }
      } catch (error) {
        console.error(`Failed to import canvas ${canvas.id}.`, error);
        totals.failed++;
      }
    }
  }

  if (sweep) {
    const { missing, deleted, remaining, unknown, recoveredBytes } =
      sweepTotals;
    console.log(
      `missing=${missing} deleted=${deleted} remaining=${remaining} unknown=${unknown} recoveredBytes=${recoveredBytes}`
    );
    if (remaining || unknown) process.exitCode = 1;
  } else {
    const { imported, empty, reseeded, failed } = totals;
    console.log(
      `imported=${imported} empty=${empty} reseeded=${reseeded} failed=${failed}`
    );
    if (failed) process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}

async function sweepCanvas(canvas: { id: string; organizationId: string }) {
  try {
    const result = await sweepLiveblocksRoom(repository, liveblocks, canvas);
    sweepTotals[result.status]++;
    if (result.status === 'missing') {
      console.log(`Canvas ${canvas.id} found=no recoveredBytes=0 deleted=no`);
      return;
    }
    sweepTotals.recoveredBytes += result.recoveredBytes;
    if (result.status === 'remaining') {
      console.error(
        `Canvas ${canvas.id} found=yes recoveredBytes=${result.recoveredBytes} deleted=no deltaBytes=${result.deltaBytes}`,
        result.error
      );
      return;
    }
    console.log(
      `Canvas ${canvas.id} found=yes recoveredBytes=${result.recoveredBytes} deleted=yes`
    );
  } catch (error) {
    sweepTotals.unknown++;
    console.error(
      `Canvas ${canvas.id} found=unknown recoveredBytes=0 deleted=no`,
      error
    );
  }
}
