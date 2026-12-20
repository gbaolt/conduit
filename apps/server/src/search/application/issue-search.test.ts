import {
  CreateIssueInputSchema,
  EnableIssuesInputSchema,
  type IssueFields,
  IssueHitRowSchema,
} from '@conduit/contract';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { prisma } from '@/infrastructure/database/prisma.service';
import { IssueEventsService } from '@/issues/application/issue-events.service';
import { IssuesService } from '@/issues/application/issues.service';
import { PrismaIssuesRepository } from '@/issues/infrastructure/prisma-issues.repository';
import { NotificationSettingsService } from '@/notifications/application/notification-settings.service';
import { PrismaNotificationSettingsRepository } from '@/notifications/infrastructure/prisma-notification-settings.repository';
import { queryFor } from '@/realtime/application/live-streams';
import type { RoomViewer } from '@/rooms/application/rooms.service';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';
import { PrismaSearchRepository } from '@/search/infrastructure/prisma-search.repository';
import { createFakeSearchIndex } from '@/search/testing/fake-search-index';

import { SearchService } from './search.service';

vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'Issue search',
  { timeout: 20_000 },
  () => {
    const organizationId = crypto.randomUUID();
    const member = (): RoomViewer => ({
      userId: crypto.randomUUID(),
      organizationId,
      workspaceRole: 'member',
    });
    const alice = member();
    const bob = member();
    const users = [alice, bob];
    const issues = new IssuesService(
      new PrismaIssuesRepository(prisma),
      new IssueEventsService(),
      'test-preview-secret'
    );
    const { index } = createFakeSearchIndex();
    const service = new SearchService(
      new PrismaSearchRepository(prisma),
      index,
      new PrismaRoomsRepository(prisma),
      new NotificationSettingsService(
        new PrismaNotificationSettingsRepository(prisma)
      )
    );
    const search = (viewer: RoomViewer, text: string) =>
      service.query(viewer, { text }).then((result) => result.issues);
    const keys = async (viewer: RoomViewer, text: string) =>
      (await search(viewer, text)).map((hit) => hit.key);

    let shared: string;
    let secret: string;

    async function channel(
      name: string,
      prefix: string,
      memberIds: string[],
      visibility: 'PUBLIC' | 'PRIVATE' = 'PRIVATE'
    ) {
      const { id } = await prisma.room.create({
        data: {
          organizationId,
          name,
          kind: 'CHANNEL',
          visibility,
          members: {
            create: memberIds.map((userId, i) => ({
              userId,
              ...(i === 0 && { role: 'MANAGER' as const }),
            })),
          },
        },
      });
      await issues.enable(
        alice,
        EnableIssuesInputSchema.parse({ roomId: id, prefix })
      );
      return id;
    }

    const create = (roomId: string, fields: Partial<IssueFields>) =>
      issues.create(
        alice,
        CreateIssueInputSchema.parse({
          roomId,
          requestKey: crypto.randomUUID(),
          fields: { title: 'Untitled', ...fields },
        })
      );

    beforeAll(async () => {
      await prisma.user.createMany({
        data: users.map(({ userId: id }, i) => ({
          id,
          name: ['Alice', 'Bob'][i]!,
          email: `${id}@test.local`,
        })),
      });
      await prisma.organization.create({
        data: {
          id: organizationId,
          name: 'Issue search',
          slug: `issue-search-${organizationId}`,
          createdAt: new Date(),
          members: {
            create: users.map(({ userId }) => ({
              id: crypto.randomUUID(),
              userId,
              role: 'member',
              createdAt: new Date(),
            })),
          },
        },
      });
      shared = await channel('shared', 'ENG', [alice.userId, bob.userId]);
      secret = await channel('secret', 'SEC', [alice.userId]);
    });
    afterAll(async () => {
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.user.deleteMany({
        where: { id: { in: users.map(({ userId }) => userId) } },
      });
      await prisma.$disconnect();
    });

    it('finds an issue by its ID, in any case, before issues that only mention it', async () => {
      const target = await create(shared, {
        title: 'Invite flow',
        assigneeId: bob.userId,
      });
      await create(shared, { title: `Follow-up to ${target.key}` });

      const hits = await search(bob, target.key.toLowerCase());
      expect(hits.map((hit) => hit.key)).toEqual([
        target.key,
        expect.stringMatching(/^ENG-/),
      ]);
      expect(hits[0]).toMatchObject({
        id: target.id,
        key: target.key,
        title: 'Invite flow',
        status: 'BACKLOG',
        priority: 'NONE',
        room: { id: shared, name: 'shared', kind: 'channel' },
        assignee: { id: bob.userId, name: 'Bob', image: null },
        updatedAt: expect.any(Date),
      });
    });

    it('keeps the issue with that ID when newer issues that mention it fill the page', async () => {
      const target = await create(shared, { title: 'Pager rotation' });
      for (let i = 0; i < 3; i++) {
        await create(shared, { title: `Mentions ${target.key} round ${i}` });
      }

      const hits = await service
        .query(bob, { text: target.key, limit: 2 })
        .then((result) => result.issues);
      expect(hits).toHaveLength(2);
      expect(hits[0]).toMatchObject({ id: target.id, key: target.key });
    });

    it('matches every word in the title or description, and follows edits at once', async () => {
      const issue = await create(shared, {
        title: 'Billing export',
        description: 'Customers need a quarterly CSV',
      });
      expect(await keys(bob, 'quarterly billing')).toEqual([issue.key]);
      expect(await keys(bob, 'quarterly invoices')).toEqual([]);

      await issues.update(alice, {
        id: issue.id,
        expectedRevision: issue.revision,
        patch: { title: 'Invoice export', description: 'Monthly' },
      });
      expect(await keys(bob, 'quarterly')).toEqual([]);
      expect(await keys(bob, 'billing export')).toEqual([]);
      expect(await keys(bob, 'invoice export')).toEqual([issue.key]);
    });

    it('shows only issues the member can read, and drops them the moment access goes', async () => {
      const hidden = await create(secret, { title: 'Payroll migration' });
      expect(await keys(alice, 'payroll')).toEqual([hidden.key]);
      expect(await keys(bob, 'payroll')).toEqual([]);
      expect(await keys(bob, hidden.key)).toEqual([]);

      const revoked = await create(shared, { title: 'Payroll audit' });
      expect(await keys(bob, 'payroll')).toEqual([revoked.key]);
      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId: shared, userId: bob.userId } },
      });
      try {
        expect(await keys(bob, 'payroll')).toEqual([]);
        expect(await keys(bob, revoked.key)).toEqual([]);
      } finally {
        await prisma.roomMember.create({
          data: { roomId: shared, userId: bob.userId },
        });
      }
    });

    it('hides an issue when access goes between resolving rooms and reading issues', async () => {
      const raced = await channel('raced', 'RCE', [alice.userId, bob.userId]);
      const issue = await create(raced, { title: 'Quarterly racing plan' });
      const rooms = new PrismaRoomsRepository(prisma);
      const racing = new SearchService(
        new PrismaSearchRepository(prisma),
        index,
        Object.assign(Object.create(rooms) as PrismaRoomsRepository, {
          accessibleRoomIds: async (scope: RoomViewer) => {
            const ids = await rooms.accessibleRoomIds(scope);
            await prisma.roomMember.delete({
              where: { roomId_userId: { roomId: raced, userId: bob.userId } },
            });
            return ids;
          },
        }),
        new NotificationSettingsService(
          new PrismaNotificationSettingsRepository(prisma)
        )
      );

      const { issues: hits } = await racing.query(bob, { text: issue.key });
      expect(hits).toEqual([]);
    });

    it('streams to an open search only the hits still readable, moving on each edit', async () => {
      const room = await channel('watched', 'WCH', [alice.userId, bob.userId]);
      const issue = await create(room, { title: 'Watched while open' });
      const rows = async () => {
        const { sql, parameters } = queryFor(
          { kind: 'issueHits', issueIds: [issue.id] },
          { userId: bob.userId, organizationId }
        );
        return (
          await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
            sql,
            ...parameters
          )
        ).map((row) => IssueHitRowSchema.parse(row));
      };

      const [before] = await rows();
      expect(before).toEqual({ id: issue.id, updatedAt: expect.any(String) });
      expect(Object.keys(before!)).toEqual(['id', 'updatedAt']);

      const edited = await issues.update(alice, {
        id: issue.id,
        expectedRevision: issue.revision,
        patch: { title: 'Renamed while open' },
      });
      const [after] = await rows();
      expect(after!.updatedAt).not.toBe(before!.updatedAt);

      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId: room, userId: bob.userId } },
      });
      expect(await rows()).toEqual([]);

      await prisma.roomMember.create({
        data: { roomId: room, userId: bob.userId },
      });
      expect(await rows()).toHaveLength(1);
      await issues.delete(alice, {
        id: issue.id,
        expectedRevision: edited.revision,
      });
      expect(await rows()).toEqual([]);
    });

    it('drops a deleted issue and respects channel and author filters', async () => {
      const deleted = await create(shared, { title: 'Retire the beta' });
      await issues.delete(alice, {
        id: deleted.id,
        expectedRevision: deleted.revision,
      });
      expect(await keys(alice, 'retire')).toEqual([]);
      expect(await keys(alice, deleted.key)).toEqual([]);

      const inShared = await create(shared, { title: 'Onboarding checklist' });
      const inSecret = await create(secret, { title: 'Onboarding budget' });
      expect((await keys(alice, 'onboarding')).sort()).toEqual(
        [inShared.key, inSecret.key].sort()
      );
      expect(await keys(alice, 'in:#secret onboarding')).toEqual([
        inSecret.key,
      ]);
      expect(await keys(alice, 'from:@bob onboarding')).toEqual([]);
      expect(await keys(alice, 'has:file onboarding')).toEqual([]);
    });
  }
);
