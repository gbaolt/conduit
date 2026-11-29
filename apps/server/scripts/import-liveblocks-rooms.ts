import '@/load-env';
import 'reflect-metadata';

import { importLiveblocksRoom } from '@/canvases/application/import-liveblocks-room';
import { LiveblocksGateway } from '@/canvases/infrastructure/liveblocks.gateway';
import { PrismaCanvasesRepository } from '@/canvases/infrastructure/prisma-canvases.repository';
import { prisma } from '@/infrastructure/database/prisma.service';

const liveblocks = new LiveblocksGateway();
const repository = new PrismaCanvasesRepository(prisma);
const totals = { imported: 0, empty: 0, reseeded: 0, failed: 0 };

try {
  if (!liveblocks.enabled) throw new Error('Liveblocks is not configured.');

  let after: string | undefined;
  for (;;) {
    const canvases = await prisma.canvas.findMany({
      where: {
        deletedAt: null,
        OR: [{ yjsImportedAt: null }, { yjsImportStartedAt: { not: null } }],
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

  const { imported, empty, reseeded, failed } = totals;
  console.log(
    `imported=${imported} empty=${empty} reseeded=${reseeded} failed=${failed}`
  );
  if (failed) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
