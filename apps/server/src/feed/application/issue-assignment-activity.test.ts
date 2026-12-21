import {
  CreateIssueInputSchema,
  EnableIssuesInputSchema,
  FeedStreamRowSchema,
  type IssueFields,
} from '@conduit/contract';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaDmsRepository } from '@/dms/infrastructure/prisma-dms.repository';
import { PrismaFeedRepository } from '@/feed/infrastructure/prisma-feed.repository';
import { prisma } from '@/infrastructure/database/prisma.service';
import { IssueEventsService } from '@/issues/application/issue-events.service';
import { IssuesService } from '@/issues/application/issues.service';
import { PrismaIssuesRepository } from '@/issues/infrastructure/prisma-issues.repository';
import { MessagesService } from '@/messages/application/messages.service';
import { PrismaMessagesRepository } from '@/messages/infrastructure/prisma-messages.repository';
import { PrismaSavedMessagesRepository } from '@/messages/infrastructure/prisma-saved-messages.repository';
import { PrismaThreadsRepository } from '@/messages/infrastructure/prisma-threads.repository';
import { queryFor } from '@/realtime/application/live-streams';
import type { RoomViewer } from '@/rooms/application/rooms.service';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';

import { IssueAssignmentActivity } from './issue-assignment-activity';

vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'Issue assignments in Activity',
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
    const carol = member();
    const users = [alice, bob, carol];
    const feed = new PrismaFeedRepository(prisma);
    const messages = new MessagesService(
      new PrismaMessagesRepository(prisma),
      new PrismaRoomsRepository(prisma),
      new PrismaSavedMessagesRepository(prisma),
      new PrismaDmsRepository(prisma),
      feed,
      new PrismaThreadsRepository(prisma)
    );
    const events = new IssueEventsService();
    const issues = new IssuesService(
      new PrismaIssuesRepository(prisma),
      events,
      'test-preview-secret'
    );
    const activity = new IssueAssignmentActivity(events, feed);
    let prefixes = 0;

    beforeAll(async () => {
      await prisma.user.createMany({
        data: users.map(({ userId: id }, i) => ({
          id,
          name: ['Alice', 'Bob', 'Carol'][i]!,
          email: `${id}@test.local`,
        })),
      });
      await prisma.organization.create({
        data: {
          id: organizationId,
          name: 'Assignments',
          slug: `assignments-${organizationId}`,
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
      activity.onModuleInit();
    });
    afterAll(async () => {
      activity.onModuleDestroy();
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.user.deleteMany({
        where: { id: { in: users.map(({ userId }) => userId) } },
      });
      await prisma.$disconnect();
    });

    /** A channel with issues on, private by default, where all three people are members. */
    async function channel(visibility: 'PUBLIC' | 'PRIVATE' = 'PRIVATE') {
      const prefix = `AS${++prefixes}${organizationId
        .slice(0, 4)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, 'X')}`;
      const { id } = await prisma.room.create({
        data: {
          organizationId,
          name: prefix.toLowerCase(),
          kind: 'CHANNEL',
          visibility,
          members: {
            create: [
              { userId: alice.userId, role: 'MANAGER' },
              { userId: bob.userId },
              { userId: carol.userId },
            ],
          },
        },
      });
      await issues.enable(
        alice,
        EnableIssuesInputSchema.parse({ roomId: id, prefix })
      );
      return id;
    }

    const create = (roomId: string, fields: Partial<IssueFields> = {}) =>
      issues.create(
        alice,
        CreateIssueInputSchema.parse({
          roomId,
          requestKey: crypto.randomUUID(),
          fields: { title: 'Ship the invite flow', ...fields },
        })
      );

    /** The viewer's assignment items in one channel, newest first. */
    const assignments = (viewer: RoomViewer, roomId: string) =>
      feed
        .list({
          userId: viewer.userId,
          organizationId,
          filter: 'all',
          sources: ['issue_assigned'],
          q: '',
          limit: 50,
        })
        .then((page) =>
          page!.entries.filter((entry) => entry.room.id === roomId)
        );

    /** The viewer's rows of the `feed` stream in one channel, as an open Activity receives them. */
    async function streamRows(viewer: RoomViewer, roomId: string) {
      const { sql, parameters } = queryFor(
        { kind: 'feed' },
        { userId: viewer.userId, organizationId }
      );
      const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        sql,
        ...parameters
      );
      return rows
        .map((row) => ({ kind: row.kind, ...FeedStreamRowSchema.parse(row) }))
        .filter((row) => row.roomId === roomId);
    }

    /** The rail badge: the viewer's unread assignment rows of the `feed` stream in one channel. */
    const badge = async (viewer: RoomViewer, roomId: string) =>
      (await streamRows(viewer, roomId)).filter(
        (row) => row.kind === 'ISSUE_ASSIGNED' && !row.readAt
      ).length;

    it('adds one item per assignment, and none for a retry, a self-assignment or an unassignment', async () => {
      const roomId = await channel();
      const input = CreateIssueInputSchema.parse({
        roomId,
        requestKey: crypto.randomUUID(),
        fields: { title: 'Ship the invite flow', assigneeId: bob.userId },
      });
      const issue = await issues.create(alice, input);
      await issues.create(alice, input);
      await activity.record({
        kind: 'created',
        roomId,
        issueId: issue.id,
        rootId: issue.rootId,
        revision: issue.revision,
        assignment: { before: null, after: bob.userId },
      });

      const [entry, ...rest] = await assignments(bob, roomId);
      expect(rest).toEqual([]);
      expect(entry).toMatchObject({
        kind: 'issue_assigned',
        room: { id: roomId, kind: 'channel' },
        actor: { id: alice.userId, name: 'Alice' },
        message: { id: issue.rootId, parentId: null },
        issue: {
          id: issue.id,
          key: issue.key,
          title: 'Ship the invite flow',
          status: 'BACKLOG',
        },
        readAt: null,
      });
      expect(await badge(bob, roomId)).toBe(1);

      const toCarol = await issues.update(alice, {
        id: issue.id,
        expectedRevision: issue.revision,
        patch: { assigneeId: carol.userId },
      });
      const toBobAgain = await issues.update(carol, {
        id: issue.id,
        expectedRevision: toCarol.revision,
        patch: { assigneeId: bob.userId },
      });
      const selfAssigned = await issues.update(bob, {
        id: issue.id,
        expectedRevision: toBobAgain.revision,
        patch: { assigneeId: null },
      });
      await issues.update(alice, {
        id: issue.id,
        expectedRevision: selfAssigned.revision,
        patch: { assigneeId: alice.userId },
      });

      expect(await assignments(carol, roomId)).toMatchObject([
        { actor: { id: alice.userId } },
      ]);
      expect(await assignments(bob, roomId)).toMatchObject([
        { actor: { id: carol.userId } },
        { actor: { id: alice.userId } },
      ]);
      expect(await assignments(alice, roomId)).toEqual([]);
    });

    it('shows the issue as it is now after an edit', async () => {
      const roomId = await channel();
      const issue = await create(roomId, { assigneeId: bob.userId });
      await issues.update(alice, {
        id: issue.id,
        expectedRevision: issue.revision,
        patch: { title: 'Ship invites by Friday', status: 'IN_PROGRESS' },
      });

      expect(await assignments(bob, roomId)).toMatchObject([
        {
          issue: {
            key: issue.key,
            title: 'Ship invites by Friday',
            status: 'IN_PROGRESS',
          },
        },
      ]);
    });

    it('sends replies in the issue thread to Activity like other thread replies', async () => {
      const roomId = await channel();
      const issue = await create(roomId, { assigneeId: bob.userId });
      await messages.send(bob, {
        roomId,
        clientId: crypto.randomUUID(),
        body: 'On it',
        parentId: issue.rootId,
      });

      const replies = await feed.list({
        userId: alice.userId,
        organizationId,
        filter: 'all',
        sources: ['thread_reply'],
        q: '',
        limit: 10,
      });
      expect(replies!.entries).toMatchObject([
        {
          kind: 'thread_reply',
          actor: { id: bob.userId },
          message: { parentId: issue.rootId, body: 'On it' },
        },
      ]);
      expect(await assignments(alice, roomId)).toEqual([]);
    });

    it('hides the item and its count once the assignee loses the channel', async () => {
      const roomId = await channel();
      await create(roomId, { assigneeId: bob.userId });
      expect(await assignments(bob, roomId)).toHaveLength(1);
      expect(await badge(bob, roomId)).toBe(1);

      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: bob.userId } },
      });

      expect(await assignments(bob, roomId)).toEqual([]);
      expect(await badge(bob, roomId)).toBe(0);
    });

    it('shows an assignment in a public channel the assignee never joined, and hides it once private', async () => {
      const roomId = await channel('PUBLIC');
      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: bob.userId } },
      });
      await create(roomId, { assigneeId: bob.userId });

      expect(await assignments(bob, roomId)).toHaveLength(1);
      expect(await badge(bob, roomId)).toBe(1);

      await prisma.room.update({
        where: { id: roomId },
        data: { visibility: 'PRIVATE' },
      });
      expect(await assignments(bob, roomId)).toEqual([]);
      expect(await badge(bob, roomId)).toBe(0);
    });

    it('changes the stream for an open Activity when a read assignment is edited, deleted or hidden', async () => {
      const roomId = await channel();
      const issue = await create(roomId, { assigneeId: bob.userId });
      const [item] = await assignments(bob, roomId);
      await feed.markRead(bob.userId, [item!.id]);

      const read = await streamRows(bob, roomId);
      expect(read).toEqual([
        expect.objectContaining({
          id: item!.id,
          readAt: expect.any(Date),
          issueRevision: issue.revision,
        }),
      ]);
      expect(await badge(bob, roomId)).toBe(0);
      expect(Object.keys(read[0]!)).not.toContain('title');

      const edited = await issues.update(alice, {
        id: issue.id,
        expectedRevision: issue.revision,
        patch: { title: 'Renamed while open' },
      });
      expect(await streamRows(bob, roomId)).toEqual([
        expect.objectContaining({
          id: item!.id,
          issueRevision: edited.revision,
        }),
      ]);
      expect(edited.revision).toBeGreaterThan(issue.revision);

      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: bob.userId } },
      });
      expect(await streamRows(bob, roomId)).toEqual([]);

      await prisma.roomMember.create({ data: { roomId, userId: bob.userId } });
      expect(await streamRows(bob, roomId)).toHaveLength(1);
      await issues.delete(alice, {
        id: issue.id,
        expectedRevision: edited.revision,
      });
      expect(await streamRows(bob, roomId)).toEqual([]);
    });

    it('waits behind an issue edit that holds the card, without a deadlock', async () => {
      const roomId = await channel();
      const issue = await create(roomId, { assigneeId: bob.userId });
      await prisma.activityItem.deleteMany({
        where: { messageId: issue.rootId },
      });

      let recording!: Promise<void>;
      await prisma.$transaction(
        async (tx) => {
          // The lock order an issue update or delete takes: card, then issue.
          await tx.$queryRaw`SELECT "id" FROM "Message" WHERE "id" = ${issue.rootId} FOR UPDATE`;
          recording = activity.record({
            kind: 'created',
            roomId,
            issueId: issue.id,
            rootId: issue.rootId,
            revision: issue.revision,
            assignment: { before: null, after: bob.userId },
          });
          await new Promise((resolve) => setTimeout(resolve, 500));
          await tx.$queryRaw`SELECT "id" FROM "Issue" WHERE "id" = ${issue.id} FOR UPDATE`;
        },
        { timeout: 20_000 }
      );
      await recording;

      expect(await assignments(bob, roomId)).toHaveLength(1);
    });

    it('removes the item with the issue, even when the deletion races the event', async () => {
      const roomId = await channel();
      const deleted = await create(roomId, { assigneeId: bob.userId });
      await issues.delete(alice, {
        id: deleted.id,
        expectedRevision: deleted.revision,
      });

      const racing = await create(roomId, { assigneeId: carol.userId });
      await prisma.activityItem.deleteMany({
        where: { messageId: racing.rootId },
      });
      await Promise.all([
        issues.delete(alice, {
          id: racing.id,
          expectedRevision: racing.revision,
        }),
        activity.record({
          kind: 'created',
          roomId,
          issueId: racing.id,
          rootId: racing.rootId,
          revision: racing.revision,
          assignment: { before: null, after: carol.userId },
        }),
      ]);

      expect(
        await prisma.activityItem.count({
          where: { messageId: { in: [deleted.rootId, racing.rootId] } },
        })
      ).toBe(0);
      expect(await assignments(bob, roomId)).toEqual([]);
      expect(await assignments(carol, roomId)).toEqual([]);
      expect(await badge(carol, roomId)).toBe(0);
    });
  }
);
