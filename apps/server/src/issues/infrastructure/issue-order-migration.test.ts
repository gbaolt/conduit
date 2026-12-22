import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { prisma } from '@/infrastructure/database/prisma.service';

describe.skipIf(!process.env.TEST_DATABASE_URL)('issue order migration', () => {
  it('preserves newest-first order and descending id ties for existing rows', async () => {
    const sql = await readFile(
      new URL(
        '../../../database/migrations/36_issue_order/migration.sql',
        import.meta.url
      ),
      'utf8'
    );
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        CREATE TEMP TABLE "Issue" (
          "id" text PRIMARY KEY, "channelId" text, "status" text,
          "organizationId" text, "assigneeId" text, "creatorId" text,
          "createdAt" timestamp(3) NOT NULL
        ) ON COMMIT DROP
      `;
      await tx.$executeRaw`CREATE INDEX "Issue_channelId_status_createdAt_id_idx" ON "Issue" ("channelId", "status", "createdAt", "id")`;
      await tx.$executeRaw`CREATE INDEX "Issue_organizationId_assigneeId_createdAt_id_idx" ON "Issue" ("organizationId", "assigneeId", "createdAt", "id")`;
      await tx.$executeRaw`CREATE INDEX "Issue_organizationId_creatorId_createdAt_id_idx" ON "Issue" ("organizationId", "creatorId", "createdAt", "id")`;
      await tx.$executeRaw`
        INSERT INTO "Issue" ("id", "createdAt") VALUES
          ('old', '2026-01-01T00:00:00.001'),
          ('a', '2026-01-02T00:00:00.123'),
          ('z', '2026-01-02T00:00:00.123')
      `;
      for (const statement of sql.split(';').filter((part) => part.trim())) {
        await tx.$executeRawUnsafe(statement);
      }
      const rows = await tx.$queryRaw<{ id: string; rank: number }[]>`
        SELECT "id", "rank" FROM "Issue" ORDER BY "rank", "createdAt" DESC, "id" DESC
      `;
      expect(rows.map((row) => row.id)).toEqual(['z', 'a', 'old']);
      expect(rows.map((row) => row.rank)).toEqual([
        -Date.parse('2026-01-02T00:00:00.123Z'),
        -Date.parse('2026-01-02T00:00:00.123Z'),
        -Date.parse('2026-01-01T00:00:00.001Z'),
      ]);
    });
  });
});
