/**
 * Writes a `MessageLink` row for every link in every live message, for the room's Files & links tab.
 *
 *   pnpm --filter server db:backfill-message-links -- --dry-run   counts what it would write
 *   pnpm --filter server db:backfill-message-links                writes the rows
 *
 * Writes to DATABASE_URL. A row that exists is left alone, so it can be stopped and rerun.
 */
import '@/load-env';
import 'reflect-metadata';

import { prisma } from '@/infrastructure/database/prisma.service';
import { messageLinksIn } from '@/messages/domain/message-links';

const BATCH = 500;
const dryRun = process.argv.includes('--dry-run');

let messages = 0;
let withLinks = 0;
let links = 0;
let written = 0;
let after = '';
for (;;) {
  const batch = await prisma.message.findMany({
    where: { deletedAt: null, id: { gt: after } },
    orderBy: { id: 'asc' },
    take: BATCH,
    select: { id: true, roomId: true, body: true, createdAt: true },
  });
  if (batch.length === 0) break;

  const data = batch.flatMap((message) =>
    messageLinksIn(message.body).map((link) => ({
      ...link,
      messageId: message.id,
      roomId: message.roomId,
      createdAt: message.createdAt,
    }))
  );
  messages += batch.length;
  withLinks += new Set(data.map((row) => row.messageId)).size;
  links += data.length;
  if (!dryRun && data.length > 0) {
    const { count } = await prisma.messageLink.createMany({
      data,
      skipDuplicates: true,
    });
    written += count;
  }
  after = batch.at(-1)!.id;
}

console.log(
  dryRun
    ? `Dry run: ${links} links in ${withLinks} of ${messages} messages would be written. Nothing was written.`
    : `${links} links in ${withLinks} of ${messages} messages. Wrote ${written} new rows, and ${links - written} already existed.`
);
await prisma.$disconnect();
