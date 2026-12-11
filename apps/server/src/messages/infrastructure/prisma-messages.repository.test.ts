import {
  addReaction,
  REACTION_EMOJI_MAX,
  removeReaction,
} from '@conduit/contract';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { prisma } from '@/infrastructure/database/prisma.service';

import { PrismaMessagesRepository } from './prisma-messages.repository';

// vi.hoisted runs before the imports above.
vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

const connectionString = process.env.TEST_DATABASE_URL;

describe.skipIf(!connectionString)('PrismaMessagesRepository', () => {
  const repository = new PrismaMessagesRepository(prisma);
  const run = crypto.randomUUID();
  const organizationId = run;
  const userId = `${run}-user`;
  const recipientId = `${run}-recipient`;
  const roomId = `${run}-channel`;
  const mentions = { userIds: [], channel: false, here: false };

  const send = (clientId: string, body = clientId) =>
    repository.send({
      roomId,
      authorId: userId,
      clientId,
      body,
      mentions,
      items: () => [],
    });

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [userId, recipientId].map((id) => ({
        id,
        name: id,
        email: `${id}@test.local`,
      })),
    });
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: 'Acme',
        slug: `acme-${run}`,
        createdAt: new Date(),
      },
    });
    await prisma.room.create({
      data: { id: roomId, organizationId, name: 'design' },
    });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({
      where: { id: { in: [userId, recipientId] } },
    });
    await prisma.$disconnect();
  });

  it('stores a message, bumps lastMessageAt, and returns the transaction id', async () => {
    const { message, txid } = await send('first');

    expect(txid).toMatch(/^\d+$/);
    const channel = await prisma.room.findUniqueOrThrow({
      where: { id: roomId },
    });
    expect(channel.lastMessageAt).toEqual(message.createdAt);
  });

  it('returns the stored row for a retried clientId', async () => {
    const first = await send('retry', 'one');
    const again = await send('retry', 'two');

    expect(again.txid).toBeNull();
    expect(again.message.id).toBe(first.message.id);
    expect(again.message.body).toBe('one');
    expect(
      await prisma.message.count({ where: { roomId, clientId: 'retry' } })
    ).toBe(1);
  });

  it('pages newest first without skipping or repeating rows that share a createdAt', async () => {
    const paging = await prisma.room.create({
      data: { organizationId, name: 'paging' },
    });
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    await prisma.message.createMany({
      data: ['a', 'b', 'c', 'd', 'e'].map((id) => ({
        id: `${run}-${id}`,
        roomId: paging.id,
        authorId: userId,
        clientId: id,
        body: id,
        createdAt,
      })),
    });

    const first = await repository.list(paging.id, { limit: 2 });
    const second = await repository.list(paging.id, {
      limit: 2,
      before: first?.messages.at(-1)?.id,
    });
    const third = await repository.list(paging.id, {
      limit: 2,
      before: second?.messages.at(-1)?.id,
    });

    const ids = [first, second, third].flatMap((page) =>
      page!.messages.map((message) => message.body)
    );
    expect(ids).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect([first?.hasMore, second?.hasMore, third?.hasMore]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('refuses a cursor from another channel', async () => {
    const { message } = await send('cursor');
    const other = await prisma.room.create({
      data: { organizationId, name: 'other' },
    });

    await expect(
      repository.list(other.id, { limit: 10, before: message.id })
    ).resolves.toBeNull();
  });

  it('leaves a deleted message without replies out of the list', async () => {
    const { message } = await send('to-delete');
    await repository.markDeleted(message.id);

    const page = await repository.list(roomId, { limit: 100 });

    expect(page?.messages.map((m) => m.id)).not.toContain(message.id);
  });

  it('keeps every reaction when members react at the same time', async () => {
    const { message } = await send('reactions');
    const reactors = ['a', 'b', 'c', 'd', 'e'];

    await Promise.all(
      reactors.map((id) =>
        repository.updateReactions(message.id, (current) =>
          addReaction(current, '👍', id)
        )
      )
    );

    const stored = await repository.find(message.id);
    expect([...(stored?.reactions['👍'] ?? [])].sort()).toEqual(reactors);
  });

  it('refuses a new emoji past the cap without writing', async () => {
    const { message } = await send('cap');
    for (let i = 0; i < REACTION_EMOJI_MAX; i++) {
      await repository.updateReactions(message.id, (current) =>
        addReaction(current, `e${i}`, 'a')
      );
    }

    const refused = await repository.updateReactions(message.id, (current) =>
      addReaction(current, 'extra', 'a')
    );

    expect(refused).toBeNull();
    const stored = await repository.find(message.id);
    expect(Object.keys(stored?.reactions ?? {})).toHaveLength(
      REACTION_EMOJI_MAX
    );
  }, 30_000);

  it('pins, lists newest pin first, and unpins', async () => {
    const first = await send('pin-1');
    const second = await send('pin-2');
    await repository.setPinned(first.message.id, userId);
    await repository.setPinned(second.message.id, userId);

    const pinned = await repository.listPinned(roomId);
    expect(pinned.map((m) => m.id)).toEqual([
      second.message.id,
      first.message.id,
    ]);

    await repository.setPinned(second.message.id, null);
    const after = await repository.listPinned(roomId);
    expect(after.map((m) => m.id)).toEqual([first.message.id]);
  });

  it('bumps updatedAt on a reaction and a pin, so the live query carries them', async () => {
    const { message } = await send('bump');

    const reacted = await repository.updateReactions(message.id, (current) =>
      addReaction(current, '🎉', 'a')
    );
    const pinned = await repository.setPinned(message.id, userId);

    expect(reacted!.updatedAt.getTime()).toBeGreaterThanOrEqual(
      message.updatedAt.getTime()
    );
    expect(pinned.updatedAt.getTime()).toBeGreaterThanOrEqual(
      reacted!.updatedAt.getTime()
    );
  });

  describe('Activity items', () => {
    const mentionItem = (messageId: string) => ({
      organizationId,
      userId: recipientId,
      roomId,
      kind: 'mention' as const,
      key: `message:${messageId}`,
      actorId: userId,
      messageId,
    });
    const sendWithItem = (clientId: string) =>
      repository.send({
        roomId,
        authorId: userId,
        clientId,
        body: clientId,
        mentions,
        items: (message) => [mentionItem(message.id)],
      });
    const itemsOf = (messageId: string) =>
      prisma.activityItem.findMany({ where: { messageId } });

    it('writes the items with the message, and a retried send writes none again', async () => {
      const first = await sendWithItem('item-send');
      const retry = await sendWithItem('item-send');

      expect(retry.txid).toBeNull();
      expect(await itemsOf(first.message.id)).toHaveLength(1);
    });

    it('syncs the mention items on edit, adding the new and dropping the removed', async () => {
      const { message } = await sendWithItem('item-edit');

      await repository.edit(message.id, 'changed', mentions, []);
      expect(await itemsOf(message.id)).toHaveLength(0);

      await repository.edit(message.id, 'again', mentions, [
        mentionItem(message.id),
      ]);
      expect(await itemsOf(message.id)).toHaveLength(1);
    });

    it('deletes every item of a deleted message', async () => {
      const { message } = await sendWithItem('item-delete');

      await repository.markDeleted(message.id);

      expect(await itemsOf(message.id)).toHaveLength(0);
    });

    it('writes a reaction item with the reaction and removes it with the unreaction', async () => {
      const { message } = await send('item-react');
      const key = `reaction:${message.id}:${recipientId}:👍`;
      const item = {
        ...mentionItem(message.id),
        userId,
        kind: 'reaction' as const,
        key,
        actorId: recipientId,
        emoji: '👍',
      };

      await repository.updateReactions(
        message.id,
        (current) => addReaction(current, '👍', recipientId),
        { add: item }
      );
      expect(await itemsOf(message.id)).toHaveLength(1);

      await repository.updateReactions(
        message.id,
        (current) => removeReaction(current, '👍', recipientId),
        { remove: key }
      );
      expect(await itemsOf(message.id)).toHaveLength(0);
    });
  });

  describe('threads', () => {
    const reply = (
      parentId: string,
      clientId: string,
      alsoSentToChannel = false
    ) =>
      repository.send({
        roomId,
        authorId: userId,
        clientId,
        body: clientId,
        mentions,
        parentId,
        alsoSentToChannel,
        items: () => [],
      });

    it('counts every reply sent at the same time', async () => {
      const { message: root } = await send('thread-root');

      await Promise.all(
        Array.from({ length: 8 }, (_, i) => reply(root.id, `race-${i}`))
      );

      const stored = await repository.find(root.id);
      expect(stored?.replyCount).toBe(8);
      expect(stored?.lastReplyAt).toBeInstanceOf(Date);
      expect(stored!.updatedAt.getTime()).toBeGreaterThan(
        root.updatedAt.getTime()
      );
    });

    it('counts a retried reply once', async () => {
      const { message: root } = await send('retry-root');

      await reply(root.id, 'same');
      const again = await reply(root.id, 'same');

      expect(again.txid).toBeNull();
      expect((await repository.find(root.id))?.replyCount).toBe(1);
    });

    it('keeps a reply out of the channel log unless it is also sent there', async () => {
      const { message: root } = await send('log-root');
      const quiet = await reply(root.id, 'quiet');
      const loud = await reply(root.id, 'loud', true);

      const page = await repository.list(roomId, { limit: 100 });
      const ids = page!.messages.map((message) => message.id);

      expect(ids).not.toContain(quiet.message.id);
      expect(ids).toContain(loud.message.id);
    });

    it('leaves lastMessageAt alone for a reply that stays in the thread', async () => {
      const { message: root } = await send('quiet-root');
      const before = await prisma.room.findUniqueOrThrow({
        where: { id: roomId },
      });

      await reply(root.id, 'quiet-reply');

      const after = await prisma.room.findUniqueOrThrow({
        where: { id: roomId },
      });
      expect(after.lastMessageAt).toEqual(before.lastMessageAt);
    });

    it('lists replies newest first, pages them, and drops a deleted one', async () => {
      const { message: root } = await send('page-root');
      const a = await reply(root.id, 'page-a');
      const b = await reply(root.id, 'page-b');
      const c = await reply(root.id, 'page-c');
      await repository.markDeleted(b.message.id);

      const first = await repository.listReplies(roomId, root.id, {
        limit: 1,
      });
      const second = await repository.listReplies(roomId, root.id, {
        limit: 1,
        before: first?.messages.at(-1)?.id,
      });

      expect(first?.messages.map((m) => m.id)).toEqual([c.message.id]);
      expect(first?.hasMore).toBe(true);
      expect(second?.messages.map((m) => m.id)).toEqual([a.message.id]);
      expect(second?.hasMore).toBe(false);
    });

    it('refuses a cursor from another thread', async () => {
      const { message: one } = await send('cursor-one');
      const { message: two } = await send('cursor-two');
      const inOne = await reply(one.id, 'in-one');

      await expect(
        repository.listReplies(roomId, two.id, {
          limit: 10,
          before: inOne.message.id,
        })
      ).resolves.toBeNull();
    });

    it('takes a deleted reply off the count once, even when deleted twice at once', async () => {
      const { message: root } = await send('count-root');
      const first = await reply(root.id, 'first');
      await reply(root.id, 'second');

      await Promise.all([
        repository.markDeleted(first.message.id),
        repository.markDeleted(first.message.id),
      ]);

      expect((await repository.find(root.id))?.replyCount).toBe(1);
    });

    it('keeps a deleted root with replies in the log', async () => {
      const { message: root } = await send('tomb-root');
      await reply(root.id, 'tomb-reply');
      await repository.markDeleted(root.id);

      const page = await repository.list(roomId, { limit: 100 });

      expect(page?.messages.map((m) => m.id)).toContain(root.id);
    });
  });

  describe('listForSummary', () => {
    it('reads the channel log, or one thread with its root, oldest first, and leaves deleted messages out', async () => {
      const summaryChannel = await prisma.room.create({
        data: { organizationId, name: 'summary' },
      });
      const post = (clientId: string, extra: { parentId?: string } = {}) =>
        repository.send({
          roomId: summaryChannel.id,
          authorId: userId,
          clientId: `summary-${clientId}`,
          body: clientId,
          mentions,
          items: () => [],
          ...extra,
        });
      const top = await post('top');
      const quiet = await post('quiet', { parentId: top.message.id });
      const gone = await post('gone');
      await post('last');
      await repository.markDeleted(gone.message.id);

      const log = await repository.listForSummary(summaryChannel.id, {
        limit: 100,
      });
      const thread = await repository.listForSummary(summaryChannel.id, {
        threadId: top.message.id,
        limit: 100,
      });
      const newest = await repository.listForSummary(summaryChannel.id, {
        limit: 1,
      });

      expect(log.map((m) => m.body)).toEqual(['top', 'last']);
      expect(thread.map((m) => m.id)).toEqual([
        top.message.id,
        quiet.message.id,
      ]);
      expect(newest.map((m) => m.body)).toEqual(['last']);
    });
  });

  describe('listForCatchUp', () => {
    it('reads what the member has not read, plus the messages behind their unread items', async () => {
      const room = await prisma.room.create({
        data: { organizationId, name: 'catch-up' },
      });
      const quiet = await prisma.room.create({
        data: { organizationId, name: 'catch-up-quiet' },
      });
      await prisma.roomMember.createMany({
        data: [room.id, quiet.id].map((id) => ({
          roomId: id,
          userId: recipientId,
          joinedAt: new Date(0),
        })),
      });
      const post = (
        roomId: string,
        clientId: string,
        extra: { parentId?: string; authorId?: string } = {}
      ) =>
        repository.send({
          roomId,
          authorId: extra.authorId ?? userId,
          clientId: `catch-up-${clientId}`,
          body: clientId,
          mentions,
          parentId: extra.parentId,
          items: () => [],
        });
      const old = await post(room.id, 'old');
      await prisma.readState.create({
        data: {
          roomId: room.id,
          userId: recipientId,
          lastReadAt: old.message.createdAt,
          lastReadMessageId: old.message.id,
        },
      });
      const top = await post(room.id, 'top');
      const reply = await post(room.id, 'reply', { parentId: top.message.id });
      await post(room.id, 'other-reply', { parentId: top.message.id });
      await post(room.id, 'mine', { authorId: recipientId });
      const gone = await post(room.id, 'gone');
      await repository.markDeleted(gone.message.id);
      await post(quiet.id, 'quiet');
      await prisma.activityItem.create({
        data: {
          organizationId,
          userId: recipientId,
          roomId: room.id,
          kind: 'THREAD_REPLY',
          key: `message:${reply.message.id}`,
          actorId: userId,
          messageId: reply.message.id,
        },
      });

      const read = await repository.listForCatchUp({
        userId: recipientId,
        roomIds: [room.id],
        itemRoomIds: [room.id],
        limit: 100,
      });
      const none = await repository.listForCatchUp({
        userId: recipientId,
        roomIds: [],
        itemRoomIds: [],
        limit: 100,
      });

      expect(read.messages.map((m) => m.body)).toEqual(['top', 'reply']);
      expect(read.itemMessageIds).toEqual([reply.message.id]);
      expect(none.messages).toEqual([]);
    });
  });
  describe('files', () => {
    const readyFile = async (overrides: { uploaderId?: string } = {}) => {
      const id = crypto.randomUUID();
      await prisma.file.create({
        data: {
          id,
          organizationId,
          uploaderId: overrides.uploaderId ?? userId,
          roomId,
          name: 'q3.pdf',
          contentType: 'application/pdf',
          size: 10,
          key: `files/${organizationId}/${id}/q3.pdf`,
          status: 'READY',
        },
      });
      return id;
    };
    const sendWith = (clientId: string, fileIds: string[]) =>
      repository.send({
        roomId,
        authorId: userId,
        clientId,
        body: '',
        mentions,
        fileIds,
        items: () => [],
      });

    it('attaches files in the order sent, and a retried send attaches nothing new', async () => {
      const [a, b] = [await readyFile(), await readyFile()];

      const { message } = await sendWith('with-files', [b!, a!]);
      const retried = await sendWith('with-files', [await readyFile()]);

      expect(message.files.map((file) => file.id)).toEqual([b, a]);
      expect(retried.txid).toBeNull();
      expect(retried.message.files.map((file) => file.id)).toEqual([b, a]);
      expect(
        await prisma.file.count({ where: { messageId: message.id } })
      ).toBe(2);
    });

    it("refuses another member's file, a file already sent, and a pending one, and stores no message", async () => {
      const theirs = await readyFile({ uploaderId: recipientId });
      const sent = await readyFile();
      await sendWith('first-use', [sent]);
      const pending = await readyFile();
      await prisma.file.update({
        where: { id: pending },
        data: { status: 'PENDING' },
      });

      for (const [clientId, fileId] of [
        ['theirs', theirs],
        ['twice', sent],
        ['pending', pending],
      ] as const) {
        await expect(sendWith(clientId, [fileId])).rejects.toMatchObject({
          code: 'FILE_UNAVAILABLE',
        });
        expect(await prisma.message.count({ where: { clientId } })).toBe(0);
      }
    });

    it('clears the files of a deleted message and marks them deleted', async () => {
      const fileId = await readyFile();
      const { message } = await sendWith('files-to-delete', [fileId]);

      await repository.markDeleted(message.id);

      expect((await repository.find(message.id))!.files).toEqual([]);
      expect(
        (await prisma.file.findUniqueOrThrow({ where: { id: fileId } }))
          .deletedAt
      ).not.toBeNull();
    });
  });

  describe('links', () => {
    const linksOf = (messageId: string) =>
      prisma.messageLink.findMany({
        where: { messageId },
        orderBy: { position: 'asc' },
      });

    it('writes the links of a new message, and a retried send writes none again', async () => {
      const { message } = await send(
        'links-send',
        'see https://www.Example.com/a, and https://b.test/x https://b.test/x'
      );
      await send('links-send', 'https://other.test');

      const links = await linksOf(message.id);
      expect(
        links.map(({ url, domain, position, roomId: linkRoomId }) => ({
          url,
          domain,
          position,
          roomId: linkRoomId,
        }))
      ).toEqual([
        {
          url: 'https://www.Example.com/a',
          domain: 'example.com',
          position: 0,
          roomId,
        },
        { url: 'https://b.test/x', domain: 'b.test', position: 1, roomId },
      ]);
      expect(links[0]!.createdAt).toEqual(message.createdAt);
    });

    it('replaces the links on edit and keeps the original createdAt', async () => {
      const { message } = await send('links-edit', 'https://old.test');

      await repository.edit(
        message.id,
        'https://new.test and https://x.test',
        mentions,
        []
      );

      const links = await linksOf(message.id);
      expect(links.map((link) => link.url)).toEqual([
        'https://new.test',
        'https://x.test',
      ]);
      expect(links.map((link) => link.createdAt)).toEqual([
        message.createdAt,
        message.createdAt,
      ]);
    });

    it('removes every link when an edit drops them', async () => {
      const { message } = await send('links-edit-none', 'https://old.test');

      await repository.edit(message.id, 'no links now', mentions, []);

      expect(await linksOf(message.id)).toEqual([]);
    });

    it('removes the links of a deleted message', async () => {
      const { message } = await send('links-delete', 'https://gone.test');

      await repository.markDeleted(message.id);

      expect(await linksOf(message.id)).toEqual([]);
    });
  });
});
