import {
  CreateIssueInputSchema,
  EnableIssuesInputSchema,
  type IssueChange,
  type IssueFields,
  IssueHistoryInputSchema,
  ListIssuesInputSchema,
  PreviewIssueInputSchema,
  UpdateIssueInputSchema,
} from '@conduit/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaDmsRepository } from '@/dms/infrastructure/prisma-dms.repository';
import { PrismaFeedRepository } from '@/feed/infrastructure/prisma-feed.repository';
import { prisma } from '@/infrastructure/database/prisma.service';
import { PrismaIssuesRepository } from '@/issues/infrastructure/prisma-issues.repository';
import { MessagesService } from '@/messages/application/messages.service';
import { PrismaMessagesRepository } from '@/messages/infrastructure/prisma-messages.repository';
import { PrismaSavedMessagesRepository } from '@/messages/infrastructure/prisma-saved-messages.repository';
import { PrismaThreadsRepository } from '@/messages/infrastructure/prisma-threads.repository';
import type { RoomViewer } from '@/rooms/application/rooms.service';
import { PrismaRoomsRepository } from '@/rooms/infrastructure/prisma-rooms.repository';
import { PrismaSearchRepository } from '@/search/infrastructure/prisma-search.repository';

import { IssueEventsService } from './issue-events.service';
import { IssuesService } from './issues.service';

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'IssuesService',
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
    const dave = member();
    const users = [alice, bob, carol, dave];
    const feed = new PrismaFeedRepository(prisma);
    const search = new PrismaSearchRepository(prisma);
    const messages = new MessagesService(
      new PrismaMessagesRepository(prisma),
      new PrismaRoomsRepository(prisma),
      new PrismaSavedMessagesRepository(prisma),
      new PrismaDmsRepository(prisma),
      feed,
      new PrismaThreadsRepository(prisma)
    );
    const events = new IssueEventsService();
    const service = new IssuesService(
      new PrismaIssuesRepository(prisma),
      events,
      'test-preview-secret'
    );

    beforeAll(async () => {
      await prisma.user.createMany({
        data: users.map(({ userId: id }) => ({
          id,
          name: id,
          email: `${id}@test.local`,
        })),
      });
      await prisma.organization.create({
        data: {
          id: organizationId,
          name: 'Issues',
          slug: `issues-${organizationId}`,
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
    });
    afterAll(async () => {
      await prisma.organization.deleteMany({ where: { id: organizationId } });
      await prisma.user.deleteMany({
        where: { id: { in: users.map(({ userId }) => userId) } },
      });
      await prisma.$disconnect();
    });

    async function room(name: string, kind: 'DM' | 'CHANNEL' = 'CHANNEL') {
      const { id } = await prisma.room.create({
        data: {
          organizationId,
          name,
          kind,
          visibility: 'PRIVATE',
          members: {
            create: [
              { userId: alice.userId, role: 'MANAGER' },
              { userId: bob.userId },
            ],
          },
        },
      });
      return id;
    }

    const enable = (roomId: string, prefix: string) =>
      service.enable(alice, EnableIssuesInputSchema.parse({ roomId, prefix }));
    const channel = async (prefix: string) => {
      const id = await room(prefix.toLowerCase());
      await enable(id, prefix);
      return id;
    };
    const request = (roomId: string, fields: Partial<IssueFields> = {}) =>
      CreateIssueInputSchema.parse({
        roomId,
        requestKey: crypto.randomUUID(),
        fields: { title: 'Ship it', ...fields },
      });
    const roomState = (id: string) =>
      prisma.room.findUniqueOrThrow({ where: { id } });

    it('saves relative order, moves across statuses atomically, and inserts new issues at the top', async () => {
      const roomId = await channel('ORDER');
      const a = await service.create(alice, request(roomId));
      const b = await service.create(alice, request(roomId));
      const c = await service.create(alice, request(roomId));
      const ids = async (status: IssueFields['status']) =>
        (
          await service.list(
            alice,
            ListIssuesInputSchema.parse({
              scope: 'room',
              roomId,
              filters: { status },
            })
          )
        ).issues.map((issue) => issue.id);
      expect(await ids('BACKLOG')).toEqual([c.id, b.id, a.id]);
      const moved = await service.update(alice, {
        id: a.id,
        expectedRevision: a.revision,
        patch: { status: 'BACKLOG', position: { beforeId: b.id } },
      });
      expect(await ids('BACKLOG')).toEqual([c.id, a.id, b.id]);
      expect(moved.revision).toBe(a.revision + 1);
      await service.update(alice, {
        id: c.id,
        expectedRevision: c.revision,
        patch: { status: 'BACKLOG', position: { afterId: b.id } },
      });
      expect(await ids('BACKLOG')).toEqual([a.id, b.id, c.id]);
      const crossing = await service.update(alice, {
        id: moved.id,
        expectedRevision: moved.revision,
        patch: { status: 'TODO', position: { top: true } },
      });
      const fresh = await service.create(
        alice,
        request(roomId, { status: 'TODO' })
      );
      expect(await ids('TODO')).toEqual([fresh.id, a.id]);
      const statusOnly = await service.update(alice, {
        id: b.id,
        expectedRevision: b.revision,
        patch: { status: 'TODO' },
      });
      expect(await ids('TODO')).toEqual([b.id, fresh.id, a.id]);
      expect(await service.get(alice, { id: a.id })).toEqual(crossing);
      const history = await service.history(alice, { id: a.id, limit: 30 });
      expect(history.events[0]?.changes).toMatchObject({
        status: { before: 'BACKLOG', after: 'TODO' },
        rank: { before: moved.rank, after: crossing.rank },
      });
      expect(statusOnly.rank).toBeLessThan(fresh.rank!);
    });

    it('rejects invalid anchors without changing the issue, status, or history', async () => {
      const roomId = await channel('ANCHOR');
      const otherRoomId = await channel('OTHERORDER');
      const moving = await service.create(alice, request(roomId));
      const wrongStatus = await service.create(
        alice,
        request(roomId, { status: 'TODO' })
      );
      const wrongRoom = await service.create(alice, request(otherRoomId));
      const deleted = await service.create(alice, request(roomId));
      await service.delete(alice, {
        id: deleted.id,
        expectedRevision: deleted.revision,
      });
      for (const anchor of [
        moving.id,
        wrongStatus.id,
        wrongRoom.id,
        deleted.id,
        'missing',
      ]) {
        await expect(
          service.update(alice, {
            id: moving.id,
            expectedRevision: moving.revision,
            patch: { status: 'BACKLOG', position: { beforeId: anchor } },
          })
        ).rejects.toMatchObject({ code: 'INVALID_POSITION' });
      }
      await expect(
        service.update(alice, {
          id: moving.id,
          expectedRevision: moving.revision,
          patch: { status: 'DONE', position: { afterId: wrongStatus.id } },
        })
      ).rejects.toMatchObject({ code: 'INVALID_POSITION' });
      expect(await service.get(alice, { id: moving.id })).toEqual(moving);
      expect(
        (await service.history(alice, { id: moving.id, limit: 30 })).events
      ).toHaveLength(1);
    });

    it('serializes concurrent moves while rebalancing an exhausted rank gap', async () => {
      const roomId = await channel('PRECISION');
      const issues = [];
      for (let i = 0; i < 4; i++)
        issues.push(await service.create(alice, request(roomId)));
      const [a, b, c, d] = issues;
      const ranks = [1, 1 + Number.EPSILON, 100, 200];
      for (let i = 0; i < issues.length; i++) {
        await prisma.issue.update({
          where: { id: issues[i]!.id },
          data: { rank: ranks[i] },
        });
      }
      await Promise.all(
        [c!, d!].map((issue) =>
          service.update(alice, {
            id: issue.id,
            expectedRevision: issue.revision,
            patch: { status: 'BACKLOG', position: { beforeId: b!.id } },
          })
        )
      );
      const page = await service.list(
        alice,
        ListIssuesInputSchema.parse({ scope: 'room', roomId })
      );
      expect(page.issues.map((issue) => issue.id)).toEqual([
        a!.id,
        expect.any(String),
        expect.any(String),
        b!.id,
      ]);
      expect(new Set(page.issues.map((issue) => issue.id))).toEqual(
        new Set(issues.map((issue) => issue.id))
      );
      expect(new Set(page.issues.map((issue) => issue.rank)).size).toBe(4);
      for (let i = 1; i < page.issues.length; i++) {
        expect(page.issues[i]!.rank).toBeGreaterThan(page.issues[i - 1]!.rank!);
      }
      const current = page.issues[1]!;
      const racing = await Promise.allSettled(
        [0, 1].map(() =>
          service.update(alice, {
            id: current.id,
            expectedRevision: current.revision,
            patch: { status: 'BACKLOG', position: { top: true } },
          })
        )
      );
      expect(
        racing.filter((result) => result.status === 'fulfilled')
      ).toHaveLength(1);
      expect(
        racing.filter((result) => result.status === 'rejected')
      ).toMatchObject([{ reason: { code: 'ISSUE_CONFLICT' } }]);
    });

    it('paginates tied ranks and timestamps without duplicates or omissions', async () => {
      const roomId = await channel('RANKPAGE');
      const issues = [];
      for (let i = 0; i < 3; i++)
        issues.push(await service.create(alice, request(roomId)));
      await prisma.issue.updateMany({
        where: { roomId },
        data: { rank: 10, createdAt: new Date('2026-01-01T00:00:00Z') },
      });
      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await service.list(alice, {
          scope: 'room',
          roomId,
          limit: 1,
          cursor,
        });
        ids.push(...page.issues.map((issue) => issue.id));
        cursor = page.nextCursor ?? undefined;
        expect(ids.length).toBeLessThanOrEqual(issues.length);
      } while (cursor);
      expect(ids).toEqual(
        issues
          .map((issue) => issue.id)
          .sort()
          .reverse()
      );
    });

    it('reserves one normalized workspace prefix and leaves the losing room untouched', async () => {
      const rooms = await Promise.all([room('first'), room('second')]);
      const results = await Promise.allSettled(
        rooms.map((id, i) => enable(id, i ? 'eng' : 'ENG'))
      );
      expect(results.filter((r) => r.status === 'rejected')).toMatchObject([
        { reason: { code: 'ISSUE_PREFIX_TAKEN', data: { field: 'prefix' } } },
      ]);
      const states = await Promise.all(rooms.map(roomState));
      const winner = states.find((s) => s.issuePrefix === 'ENG')!;
      expect(winner.tabLayout).toMatchObject({
        order: expect.arrayContaining(['issues']),
      });
      expect(states.find((s) => !s.issuePrefix)?.tabLayout).toEqual({
        order: [],
        hidden: [],
      });
      await expect(enable(winner.id, 'RENAME')).rejects.toMatchObject({
        code: 'ISSUE_PREFIX_TAKEN',
        data: { field: 'prefix' },
      });
      expect((await roomState(winner.id)).issuePrefix).toBe('ENG');
    });

    it('allocates consecutive numbers for racing creates and deduplicates racing retries', async () => {
      const roomId = await channel('RUN');
      const first = request(roomId);
      const [a, b, retry] = await Promise.all([
        service.create(alice, first),
        service.create(alice, request(roomId)),
        service.create(alice, first),
      ]);
      expect([a.key, b.key].sort()).toEqual(['RUN-1', 'RUN-2']);
      expect(a.rank).toBeTypeOf('number');
      expect(b.rank).not.toBe(a.rank);
      expect(retry).toEqual(a);
      expect((await roomState(roomId)).issueCounter).toBe(2);
      expect(await prisma.message.count({ where: { roomId } })).toBe(2);
      expect(
        await prisma.message.findUnique({ where: { issueId: a.id } })
      ).toMatchObject({
        id: a.rootId,
        parentId: null,
        roomId,
        body: expect.stringContaining(a.title),
      });
      expect(await prisma.issueEvent.count({ where: { issueId: a.id } })).toBe(
        1
      );
      await expect(
        service.create(alice, {
          ...first,
          fields: { ...first.fields, title: 'Another title' },
        })
      ).rejects.toMatchObject({ code: 'REQUEST_KEY_REUSED' });
      await expect(service.get(bob, { key: a.key })).resolves.toEqual(a);
    });

    it('rolls back the issue, history and number when the root insert fails', async () => {
      const roomId = await channel('FAIL');
      const input = request(roomId);
      const failing = prisma.$extends({
        query: {
          message: {
            create() {
              throw new Error('root insert failed');
            },
          },
        },
      });
      // Keep the failure local to this repository and let Postgres do the rollback.
      const db = new Proxy(prisma, {
        get(target, key) {
          return key === '$transaction'
            ? failing.$transaction.bind(failing)
            : Reflect.get(target, key);
        },
      });
      const broken = new IssuesService(
        new PrismaIssuesRepository(db),
        events,
        'test-preview-secret'
      );
      await expect(broken.create(alice, input)).rejects.toThrow(
        'root insert failed'
      );
      expect(await prisma.issue.count({ where: { roomId } })).toBe(0);
      expect((await roomState(roomId)).issueCounter).toBe(0);
      await expect(service.create(alice, input)).resolves.toMatchObject({
        key: 'FAIL-1',
      });
    });

    it('returns one winner and the current revision on stale writes without moving the card', async () => {
      const roomId = await channel('EDIT');
      const issue = await service.create(alice, request(roomId));
      const { id, rootId, revision: expectedRevision } = issue;
      const before = await messages.get(alice, rootId);
      const { lastMessageAt } = await roomState(roomId);
      const edits = await Promise.allSettled(
        [alice, bob].map((viewer, i) =>
          service.update(
            viewer,
            UpdateIssueInputSchema.parse({
              id,
              expectedRevision,
              patch: { title: i ? 'Blue' : 'Red' },
            })
          )
        )
      );
      const current = await service.get(alice, { id });
      expect(current).toMatchObject({ revision: expectedRevision + 1, rootId });
      expect(edits).toEqual(
        expect.arrayContaining([
          { status: 'fulfilled', value: current },
          {
            status: 'rejected',
            reason: expect.objectContaining({
              code: 'ISSUE_CONFLICT',
              data: { current },
            }),
          },
        ])
      );
      await expect(
        service.delete(alice, { id, expectedRevision })
      ).rejects.toMatchObject({ code: 'ISSUE_CONFLICT', data: { current } });
      expect(await messages.get(bob, rootId)).toMatchObject({
        body: expect.stringContaining(current.title),
        createdAt: before.createdAt,
      });
      expect((await roomState(roomId)).lastMessageAt).toEqual(lastMessageAt);
      const page = await service.history(
        bob,
        IssueHistoryInputSchema.parse({ id, limit: 1 })
      );
      expect(page.events).toMatchObject([
        {
          revision: current.revision,
          changes: { title: { before: issue.title, after: current.title } },
        },
      ]);
      const older = await service.history(
        bob,
        IssueHistoryInputSchema.parse({ id, cursor: page.nextCursor, limit: 1 })
      );
      expect(older.events.map((e) => e.revision)).toEqual([expectedRevision]);
      expect(older.nextCursor).toBeNull();
    });

    it('uses tab and posting policy, rejects DMs and non-readers, and keeps archives readable', async () => {
      const dm = await room('dm', 'DM');
      await expect(enable(dm, 'BAD')).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(service.create(alice, request(dm))).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      const roomId = await room('restricted');
      const where = { id: roomId };
      await prisma.room.update({
        where,
        data: { tabAudience: 'MANAGERS', postAudience: 'MANAGERS' },
      });
      await expect(
        service.enable(bob, { roomId, prefix: 'BAD' })
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await enable(roomId, 'SEC');
      await expect(service.create(bob, request(roomId))).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(
        service.create(alice, request(roomId, { assigneeId: carol.userId }))
      ).rejects.toMatchObject({ code: 'INVALID_ASSIGNEE' });
      const issue = await service.create(alice, request(roomId));
      const { id, revision: expectedRevision } = issue;
      const input = { id, expectedRevision, patch: { title: 'Blocked' } };
      await expect(service.update(bob, input)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(
        service.get(carol, { key: issue.key })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await prisma.room.update({ where, data: { archivedAt: new Date() } });
      await expect(service.get(bob, { id })).resolves.toEqual(issue);
      await expect(service.update(alice, input)).rejects.toMatchObject({
        code: 'CHANNEL_ARCHIVED',
      });
      await expect(
        service.delete(alice, { id, expectedRevision })
      ).rejects.toMatchObject({ code: 'CHANNEL_ARCHIVED' });
    });

    it('rechecks access before disclosing a conflict or listing a revoked assignment', async () => {
      const roomId = await channel('REV');
      const issue = await service.create(
        alice,
        request(roomId, { assigneeId: bob.userId })
      );
      const { id, revision: expectedRevision } = issue;
      const input = { id, expectedRevision, patch: { title: 'Private' } };
      const assigned = async () =>
        (
          await service.list(
            bob,
            ListIssuesInputSchema.parse({ scope: 'assigned' })
          )
        ).issues.map((i) => i.id);
      expect(await assigned()).toContain(id);
      await service.update(alice, input);
      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: bob.userId } },
      });
      await expect(service.update(bob, input)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        service.delete(bob, { id, expectedRevision })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await assigned()).not.toContain(id);
    });

    it('refuses writes from a deactivated or removed workspace member', async () => {
      const roomId = await channel('GONE');
      await prisma.roomMember.create({
        data: { roomId, userId: dave.userId },
      });
      const issue = await service.create(alice, request(roomId));
      const { id, revision: expectedRevision } = issue;
      const input = { id, expectedRevision, patch: { title: 'Renamed' } };
      const membership = await prisma.member.findFirstOrThrow({
        where: { organizationId, userId: dave.userId },
      });

      await prisma.memberDeactivation.create({
        data: { memberId: membership.id, deactivatedById: alice.userId },
      });
      await expect(service.update(dave, input)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        service.delete(dave, { id, expectedRevision })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });

      await prisma.memberDeactivation.delete({
        where: { memberId: membership.id },
      });
      const renamed = await service.update(dave, input);
      expect(renamed.title).toBe('Renamed');

      await prisma.member.delete({ where: { id: membership.id } });
      await expect(
        service.update(dave, {
          id,
          expectedRevision: renamed.revision,
          patch: { title: 'Again' },
        })
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect((await service.get(alice, { id })).title).toBe('Renamed');
    });

    it('binds cross-room confirmation to the draft, actor, destination and source revision', async () => {
      const sourceRoom = await room('private', 'DM');
      const roomId = await channel('PLAN');
      const other = await channel('OTHER');
      await prisma.roomMember.create({
        data: { roomId, userId: carol.userId },
      });
      const { message: source } = await messages.send(alice, {
        roomId: sourceRoom,
        clientId: crypto.randomUUID(),
        body: 'Confidential conversation',
      });
      const input = { ...request(roomId), sourceMessageId: source.id };
      const draft = PreviewIssueInputSchema.parse({
        roomId,
        fields: input.fields,
        sourceMessageId: source.id,
      });
      await expect(service.preview(carol, draft)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      const preview = await service.preview(alice, draft);
      expect(preview).toMatchObject({ roomId, fields: draft.fields });
      const confirmed = { ...input, confirmation: preview.confirmation };
      const denial = { code: 'PREVIEW_REQUIRED' };
      await expect(service.create(alice, input)).rejects.toMatchObject(denial);
      await expect(service.create(bob, confirmed)).rejects.toMatchObject(
        denial
      );
      await expect(
        service.create(alice, { ...confirmed, roomId: other })
      ).rejects.toMatchObject(denial);
      await expect(
        service.create(alice, {
          ...confirmed,
          fields: { ...input.fields, title: 'Changed' },
        })
      ).rejects.toMatchObject(denial);
      await messages.edit(alice, source.id, 'Updated private text');
      await expect(service.create(alice, confirmed)).rejects.toMatchObject(
        denial
      );
      const { confirmation } = await service.preview(alice, draft);
      const issue = await service.create(alice, { ...input, confirmation });
      expect(issue.sourceMessageId).toBe(source.id);
      const { id } = issue;
      const visible = await service.get(carol, { id });
      expect(visible.sourceMessageId).toBeNull();
      await service.update(alice, {
        id,
        expectedRevision: issue.revision,
        patch: { status: 'DONE' },
      });
      await expect(
        service.update(carol, {
          id,
          expectedRevision: issue.revision,
          patch: { status: 'TODO' },
        })
      ).rejects.toMatchObject({
        code: 'ISSUE_CONFLICT',
        data: { current: { id, sourceMessageId: null } },
      });
      const history = await service.history(
        carol,
        IssueHistoryInputSchema.parse({ id })
      );
      const card = await messages.get(carol, issue.rootId);
      const output = JSON.stringify({ visible, history, card });
      for (const secret of [
        source.id,
        sourceRoom,
        source.body,
        'Updated private text',
      ])
        expect(output).not.toContain(secret);
      await messages.delete(alice, source.id);
      expect(
        (await prisma.issue.findUniqueOrThrow({ where: { id } }))
          .sourceMessageId
      ).toBeNull();
    });

    it.each([
      { reason: 'source membership revoked', prefix: 'RACCESS' },
      { reason: 'reply deleted', prefix: 'RDELETE' },
      { reason: 'parent deleted', prefix: 'RPARENT' },
    ])(
      'preserves a reply backlink until $reason',
      async ({ reason, prefix }) => {
        const sourceRoom = await room(`source-${prefix.toLowerCase()}`);
        const roomId = await channel(prefix);
        await prisma.roomMember.create({
          data: { roomId, userId: carol.userId },
        });
        const { message: parent } = await messages.send(alice, {
          roomId: sourceRoom,
          clientId: crypto.randomUUID(),
          body: 'Thread context',
        });
        const { message: reply } = await messages.send(alice, {
          roomId: sourceRoom,
          parentId: parent.id,
          clientId: crypto.randomUUID(),
          body: 'File this reply',
        });
        const input = { ...request(roomId), sourceMessageId: reply.id };
        const draft = PreviewIssueInputSchema.parse({
          roomId,
          fields: input.fields,
          sourceMessageId: reply.id,
        });
        const { confirmation } = await service.preview(alice, draft);
        const issue = await service.create(alice, { ...input, confirmation });
        expect(issue.sourceMessageId).toBe(reply.id);
        await expect(service.get(bob, { id: issue.id })).resolves.toMatchObject(
          {
            sourceMessageId: reply.id,
          }
        );
        await expect(
          service.get(carol, { id: issue.id })
        ).resolves.toMatchObject({
          sourceMessageId: null,
        });

        if (reason === 'source membership revoked') {
          await prisma.roomMember.delete({
            where: {
              roomId_userId: { roomId: sourceRoom, userId: bob.userId },
            },
          });
          await expect(
            service.get(alice, { id: issue.id })
          ).resolves.toMatchObject({
            sourceMessageId: reply.id,
          });
        } else {
          await messages.delete(
            alice,
            reason === 'reply deleted' ? reply.id : parent.id
          );
        }
        await expect(service.get(bob, { id: issue.id })).resolves.toMatchObject(
          {
            sourceMessageId: null,
          }
        );
        const page = await service.list(
          bob,
          ListIssuesInputSchema.parse({ scope: 'room', roomId })
        );
        expect(page.issues).toEqual([
          expect.objectContaining({ id: issue.id, sourceMessageId: null }),
        ]);
      }
    );

    it('requires a channel destination and preview confirmation for a DM source', async () => {
      const sourceRoom = await room('dm-source', 'DM');
      const roomId = await channel('DMFILE');
      const { message: source } = await messages.send(alice, {
        roomId: sourceRoom,
        clientId: crypto.randomUUID(),
        body: 'A DM issue',
      });
      const input = { ...request(roomId), sourceMessageId: source.id };
      const draft = PreviewIssueInputSchema.parse({
        roomId,
        fields: input.fields,
        sourceMessageId: source.id,
      });
      await expect(
        service.preview(alice, { ...draft, roomId: sourceRoom })
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(
        service.create(alice, { ...input, roomId: sourceRoom })
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.create(alice, input)).rejects.toMatchObject({
        code: 'PREVIEW_REQUIRED',
      });
      const { confirmation } = await service.preview(alice, draft);
      await expect(
        service.create(alice, { ...input, confirmation })
      ).resolves.toMatchObject({ roomId, sourceMessageId: source.id });
      expect(await prisma.issue.count({ where: { roomId: sourceRoom } })).toBe(
        0
      );
    });

    it.each([
      { change: 'source access', prefix: 'REVSOURCE', code: 'NOT_FOUND' },
      { change: 'destination access', prefix: 'REVDEST', code: 'NOT_FOUND' },
      { change: 'destination posting', prefix: 'REVPOST', code: 'FORBIDDEN' },
    ])(
      'refuses confirmation after revoking $change',
      async ({ change, prefix, code }) => {
        const sourceRoom = await room(`dm-${prefix.toLowerCase()}`, 'DM');
        const roomId = await channel(prefix);
        const { message: source } = await messages.send(alice, {
          roomId: sourceRoom,
          clientId: crypto.randomUUID(),
          body: 'Preview while access is allowed',
        });
        const input = { ...request(roomId), sourceMessageId: source.id };
        const draft = PreviewIssueInputSchema.parse({
          roomId,
          fields: input.fields,
          sourceMessageId: source.id,
        });
        const { confirmation } = await service.preview(bob, draft);
        if (change === 'destination posting') {
          await prisma.room.update({
            where: { id: roomId },
            data: { postAudience: 'MANAGERS' },
          });
        } else {
          await prisma.roomMember.delete({
            where: {
              roomId_userId: {
                roomId: change === 'source access' ? sourceRoom : roomId,
                userId: bob.userId,
              },
            },
          });
        }
        await expect(
          service.create(bob, { ...input, confirmation })
        ).rejects.toMatchObject({ code });
        await expect(service.preview(bob, draft)).rejects.toMatchObject({
          code,
        });
        expect(await prisma.issue.count({ where: { roomId } })).toBe(0);
        expect((await roomState(roomId)).issueCounter).toBe(0);
      }
    );

    it.each(['assigned', 'created', 'unassigned'] as const)(
      'lists %s issues across readable public and private channels, excluding unreadable channels',
      async (scope) => {
        const prefix = scope.toUpperCase();
        const publicId = await channel(`${prefix}PUB`);
        const privateId = await channel(`${prefix}PRIV`);
        const hiddenId = await channel(`${prefix}HIDE`);
        const roomIds = [publicId, privateId, hiddenId];
        await prisma.room.update({
          where: { id: publicId },
          data: { visibility: 'PUBLIC' },
        });
        const filed = [];
        for (const roomId of roomIds) {
          await prisma.roomMember.create({
            data: { roomId, userId: carol.userId },
          });
          filed.push(
            await service.create(
              carol,
              request(roomId, {
                assigneeId: scope === 'assigned' ? carol.userId : null,
              })
            )
          );
          await service.create(
            alice,
            request(roomId, { assigneeId: bob.userId })
          );
        }
        await prisma.roomMember.deleteMany({
          where: { roomId: { in: [publicId, hiddenId] }, userId: carol.userId },
        });
        const page = await service.list(
          carol,
          ListIssuesInputSchema.parse({ scope, limit: 100 })
        );
        const visible = page.issues.filter((issue) =>
          roomIds.includes(issue.roomId)
        );
        expect(visible.map((issue) => issue.id).sort()).toEqual(
          filed
            .filter((issue) => issue.roomId !== hiddenId)
            .map((issue) => issue.id)
            .sort()
        );
        await expect(
          service.get(carol, { id: filed[2]!.id })
        ).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      }
    );

    it('includes public readers in assignments and scopes workspace views to the viewer', async () => {
      const roomId = await channel('PUBLIC');
      await prisma.room.update({
        where: { id: roomId },
        data: { visibility: 'PUBLIC' },
      });
      const assigned = await service.create(
        alice,
        request(roomId, { assigneeId: carol.userId })
      );
      const unassigned = await service.create(bob, request(roomId));
      const view = async (
        user: RoomViewer,
        scope: 'created' | 'assigned' | 'unassigned'
      ) => {
        const page = await service.list(
          user,
          ListIssuesInputSchema.parse({ scope, limit: 100 })
        );
        return page.issues.filter((i) => i.roomId === roomId).map((i) => i.id);
      };
      expect(await view(carol, 'assigned')).toEqual([assigned.id]);
      expect(await view(alice, 'created')).toEqual([assigned.id]);
      expect(await view(bob, 'created')).toEqual([unassigned.id]);
      expect(await view(carol, 'unassigned')).toEqual([unassigned.id]);
      await expect(
        service.create(carol, request(roomId))
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('keeps a label at its first color when a later issue sends another', async () => {
      const roomId = await channel('HUE');
      const first = await service.create(
        alice,
        request(roomId, { labels: [{ name: 'Bug', color: '#ef4444' }] })
      );
      const other = await service.create(alice, request(roomId));
      const updated = await service.update(
        bob,
        UpdateIssueInputSchema.parse({
          id: other.id,
          expectedRevision: other.revision,
          patch: { labels: [{ name: 'bug', color: '#3b82f6' }] },
        })
      );
      expect(updated.labels).toEqual(first.labels);
    });

    it('applies label, assignee, priority, status and date filters before paging tied results', async () => {
      const roomId = await channel('PAGE');
      const target = {
        priority: 'HIGH',
        status: 'TODO',
        assigneeId: bob.userId,
        dueDate: '2027-01-15',
        labels: [{ name: 'Mobile', color: '#aa8800' }],
      } satisfies Partial<IssueFields>;
      const a = await service.create(alice, request(roomId, target));
      const b = await service.create(alice, request(roomId, target));
      expect(a.labels).toEqual(b.labels);
      await prisma.issue.updateMany({
        where: { roomId },
        data: { createdAt: a.createdAt, updatedAt: a.updatedAt },
      });
      for (const change of [
        { priority: 'LOW' },
        { status: 'DONE' },
        { assigneeId: null },
        { dueDate: '2027-01-16' },
        { labels: [] },
      ] satisfies Partial<IssueFields>[]) {
        await service.create(alice, request(roomId, { ...target, ...change }));
      }
      const filters = {
        assigneeId: bob.userId,
        status: 'TODO',
        priority: 'HIGH',
        labelId: a.labels[0]!.id,
        dueFrom: target.dueDate,
        dueTo: target.dueDate,
      };
      const page = (cursor?: string) =>
        service.list(
          alice,
          ListIssuesInputSchema.parse({
            scope: 'room',
            roomId,
            filters,
            cursor,
            limit: 1,
          })
        );
      const first = await page();
      expect(first.nextCursor).toBeTruthy();
      const last = await page(first.nextCursor!);
      expect([...first.issues, ...last.issues].map((i) => i.id).sort()).toEqual(
        [a.id, b.id].sort()
      );
      expect(last.nextCursor).toBeNull();
    });

    const listMatches = async (
      user: RoomViewer,
      roomId: string,
      scope: 'created' | 'assigned' | 'unassigned',
      filters: Record<string, string>
    ) => {
      const page = await service.list(
        user,
        ListIssuesInputSchema.parse({ scope, filters, limit: 100 })
      );
      return page.issues
        .filter((issue) => issue.roomId === roomId)
        .map((issue) => issue.id)
        .sort();
    };

    it.each([
      ['assigned', bob, alice, 'QA'],
      ['created', alice, bob, 'QC'],
      ['unassigned', alice, null, 'QU'],
    ] as const)(
      'searches %s issues by title, description, every term and issue key',
      async (scope, creator, assignee, prefix) => {
        const roomId = await channel(prefix);
        const file = (title: string, description: string) =>
          service.create(
            creator,
            request(roomId, {
              title,
              description,
              assigneeId: assignee?.userId ?? null,
            })
          );
        const button = await file('Login Button Broken', 'Crashes on Safari');
        const token = await file('Checkout flow', 'The LOGIN token expires');
        const other = await file('Unrelated', 'Nothing here');
        await service.create(
          scope === 'created' ? bob : alice,
          request(roomId, {
            title: 'Login outside the view',
            assigneeId: bob.userId,
          })
        );
        const find = (query: string) =>
          listMatches(alice, roomId, scope, { query });
        expect(await find('login')).toEqual([button.id, token.id].sort());
        expect(await find('BUTTON')).toEqual([button.id]);
        expect(await find('safari')).toEqual([button.id]);
        expect(await find('login   safari')).toEqual([button.id]);
        expect(await find('login checkout')).toEqual([token.id]);
        expect(await find('login nothing')).toEqual([]);
        expect(await find(`${prefix}-3`)).toEqual([other.id]);
        expect(await find(`${prefix.toLowerCase()}-1`)).toEqual([button.id]);
        expect(await find(`${prefix}-99`)).toEqual([]);
      }
    );

    it('bounds search queries to 8 unique terms and deduplicates repeated words', async () => {
      const roomId = await channel('QCAP');
      const issue = await service.create(
        alice,
        request(roomId, {
          title: 'alpha beta gamma delta',
          description: 'epsilon zeta eta theta',
        })
      );
      expect(
        await listMatches(alice, roomId, 'created', {
          query:
            'alpha beta gamma delta epsilon zeta eta theta missingnine missingten',
        })
      ).toEqual([issue.id]);
      expect(
        await listMatches(alice, roomId, 'created', {
          query: 'alpha ALPHA beta BETA gamma delta epsilon zeta eta theta',
        })
      ).toEqual([issue.id]);
    });

    it('combines the search query with scope and every other filter', async () => {
      const roomId = await channel('QF');
      const target = {
        title: 'Search target',
        priority: 'HIGH',
        status: 'TODO',
        assigneeId: bob.userId,
        dueDate: '2027-02-15',
        labels: [{ name: 'Searchable', color: '#338800' }],
      } satisfies Partial<IssueFields>;
      const match = await service.create(alice, request(roomId, target));
      for (const change of [
        { title: 'Other title' },
        { priority: 'LOW' },
        { status: 'DONE' },
        { assigneeId: null },
        { dueDate: '2027-02-16' },
        { labels: [] },
      ] satisfies Partial<IssueFields>[]) {
        await service.create(alice, request(roomId, { ...target, ...change }));
      }
      await service.create(bob, request(roomId, target));
      expect(
        await listMatches(alice, roomId, 'created', {
          query: 'target',
          assigneeId: bob.userId,
          status: 'TODO',
          priority: 'HIGH',
          labelId: match.labels[0]!.id,
          dueFrom: target.dueDate,
          dueTo: target.dueDate,
        })
      ).toEqual([match.id]);
    });

    it('never finds private channel issues for a viewer who cannot read the channel', async () => {
      const roomId = await channel('PRIV');
      const fields = {
        title: 'Secret merger plan',
        description: 'Acquire Initech',
      };
      const open = await service.create(alice, request(roomId, fields));
      const owned = await service.create(
        bob,
        request(roomId, { ...fields, assigneeId: bob.userId })
      );
      expect(open.key).toBe('PRIV-1');
      const queries = [
        'Secret merger plan',
        'Acquire Initech',
        'PRIV-1',
        'PRIV-2',
      ];
      const scopes = ['assigned', 'created', 'unassigned'] as const;
      const findAll = async (user: RoomViewer) => {
        const found = [];
        for (const scope of scopes)
          for (const query of queries)
            found.push(...(await listMatches(user, roomId, scope, { query })));
        return found;
      };
      expect(
        await listMatches(bob, roomId, 'unassigned', { query: 'PRIV-1' })
      ).toEqual([open.id]);
      expect(
        await listMatches(bob, roomId, 'created', { query: 'initech' })
      ).toEqual([owned.id]);
      expect(await findAll(carol)).toEqual([]);
      await prisma.roomMember.delete({
        where: { roomId_userId: { roomId, userId: bob.userId } },
      });
      expect(await findAll(bob)).toEqual([]);
    });

    it('publishes one assignment per committed change and none on retry', async () => {
      const roomId = await channel('EVT');
      const received: IssueChange[] = [];
      const revisions: number[] = [];
      const unsubscribe = events.subscribe(async (event) => {
        const committed = await prisma.issue.findUniqueOrThrow({
          where: { id: event.issueId },
        });
        received.push(event);
        revisions.push(committed.revision);
      });
      try {
        const input = request(roomId, { assigneeId: bob.userId });
        const { id, rootId, revision } = await service.create(alice, input);
        await service.create(alice, input);
        const { revision: next } = await service.update(alice, {
          id,
          expectedRevision: revision,
          patch: { assigneeId: null },
        });
        await service.delete(alice, { id, expectedRevision: next });
        const ids = { roomId, rootId, issueId: id };
        expect(revisions).toEqual([revision, next, next + 1]);
        expect(received).toEqual([
          {
            ...ids,
            kind: 'created',
            revision,
            assignment: { before: null, after: bob.userId },
          },
          {
            ...ids,
            kind: 'updated',
            revision: next,
            assignment: { before: bob.userId, after: null },
          },
          { ...ids, kind: 'deleted', revision: next + 1 },
        ]);
      } finally {
        unsubscribe();
      }
    });

    it('protects the card and soft-deletes the whole thread from messages, search and Activity', async () => {
      const roomId = await channel('DEL');
      const {
        id,
        rootId,
        revision: expectedRevision,
      } = await service.create(alice, request(roomId));
      await expect(
        messages.edit(alice, rootId, 'Change the card')
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(messages.delete(alice, rootId)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      const reply = (body: string) =>
        messages.send(bob, {
          roomId,
          parentId: rootId,
          clientId: crypto.randomUUID(),
          body,
        });
      await prisma.room.update({
        where: { id: roomId },
        data: { replyAudience: 'MANAGERS' },
      });
      await expect(reply('Blocked')).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await prisma.room.update({
        where: { id: roomId },
        data: { replyAudience: 'EVERYONE' },
      });
      const { message: first } = await reply('First');
      const { message: second } = await reply('Second');
      const ids = [rootId, first.id, second.id];
      const hits = () =>
        search.messages(
          { organizationId, roomIds: [roomId], authorIds: [], hasFile: false },
          ids
        );
      const activity = async () =>
        (
          await feed.list({
            organizationId,
            userId: alice.userId,
            filter: 'all',
            sources: [],
            q: '',
            limit: 100,
          })
        )?.entries.filter((e) => e.room.id === roomId);
      expect(await hits()).toHaveLength(3);
      expect(await activity()).toHaveLength(2);
      await prisma.searchSync.deleteMany({ where: { targetId: { in: ids } } });

      // Queue issue deletion first, then race it with sending and deleting replies.
      const { result } = await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Message" WHERE id = ${rootId} FOR UPDATE`;
          const waiters = async () => {
            const [row] = await tx.$queryRaw<{ count: number }[]>`
              WITH RECURSIVE blocked(pid) AS (
                SELECT pg_backend_pid()
                UNION
                SELECT a.pid FROM pg_locks a JOIN blocked b
                  ON b.pid = ANY(pg_blocking_pids(a.pid))
                WHERE NOT a.granted
              )
              SELECT count(*)::int - 1 AS count FROM blocked
            `;
            return row?.count;
          };
          const deleting = service.delete(alice, { id, expectedRevision });
          await expect.poll(waiters, { timeout: 4000 }).toBe(1);
          const result = Promise.allSettled([
            deleting,
            reply('Concurrent'),
            messages.delete(bob, first.id),
          ]);
          await expect.poll(waiters, { timeout: 4000 }).toBe(3);
          return { result };
        },
        { timeout: 10000 }
      );
      expect(await result).toMatchObject([
        { status: 'fulfilled' },
        { status: 'rejected', reason: { code: 'NOT_FOUND' } },
        { status: 'fulfilled' },
      ]);
      const rows = await prisma.message.findMany({
        where: { roomId },
      });
      expect(rows).toHaveLength(3);
      expect(
        await prisma.searchSync.count({
          where: { kind: 'MESSAGE', targetId: { in: ids } },
        })
      ).toBe(3);
      for (const row of rows)
        expect(row).toMatchObject({
          body: '',
          deletedAt: expect.any(Date),
          replyCount: 0,
        });
      expect((await messages.list(alice, { roomId })).messages).toEqual([]);
      expect(
        (await messages.listReplies(alice, { messageId: rootId })).messages
      ).toEqual([]);
      expect(await hits()).toEqual([]);
      expect(await activity()).toEqual([]);
      await expect(reply('Too late')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(service.get(alice, { id })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        service.create(alice, request(roomId))
      ).resolves.toMatchObject({ key: 'DEL-2' });
    });
  }
);
