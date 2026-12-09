import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { prisma } from '@/infrastructure/database/prisma.service';
import type {
  ListRoomLibraryQuery,
  StoredLibraryItem,
} from '@/room-library/domain/room-library.repository';

import { PrismaRoomLibraryRepository } from './prisma-room-library.repository';

// vi.hoisted runs before the imports above.
vi.hoisted(() => {
  // The prisma singleton reads DATABASE_URL on import; never let tests reach the shared database.
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://unused@localhost/unused';
});

const connectionString = process.env.TEST_DATABASE_URL;

describe.skipIf(!connectionString)('PrismaRoomLibraryRepository', () => {
  const repository = new PrismaRoomLibraryRepository(prisma);
  const run = crypto.randomUUID();
  const organizationId = run;
  const userId = `${run}-user`;
  const roomId = `${run}-room`;
  const otherRoomId = `${run}-other`;
  const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

  const list = (input: Partial<ListRoomLibraryQuery> = {}) =>
    repository.list({
      roomId,
      filter: 'all',
      sort: 'newest',
      cursor: null,
      limit: 100,
      ...input,
    });
  const labelOf = ({ entry }: StoredLibraryItem) => {
    if (entry.kind === 'file') return `file:${entry.file.name}`;
    if (entry.kind === 'canvas') return `canvas:${entry.canvas.title}`;
    return `link:${entry.url}`;
  };
  const labels = async (input: Partial<ListRoomLibraryQuery> = {}) =>
    (await list(input)).items.map(labelOf);

  const sendMessage = (
    id: string,
    second: number,
    overrides: { body?: string; deletedAt?: Date; linkPreview?: object } = {},
    inRoom = roomId
  ) =>
    prisma.message.create({
      data: {
        id: `${run}-${id}`,
        roomId: inRoom,
        authorId: userId,
        clientId: id,
        body: overrides.body ?? id,
        createdAt: at(second),
        deletedAt: overrides.deletedAt,
        linkPreview: overrides.linkPreview,
      },
    });
  const addFile = (
    id: string,
    second: number,
    options: {
      name?: string;
      contentType?: string;
      messageId?: string | null;
      status?: 'READY' | 'PENDING';
      deletedAt?: Date;
    } = {},
    inRoom = roomId
  ) =>
    prisma.file.create({
      data: {
        id: `${run}-${id}`,
        organizationId,
        uploaderId: userId,
        roomId: inRoom,
        messageId:
          options.messageId === undefined
            ? `${run}-m-${id}`
            : options.messageId,
        name: options.name ?? `${id}.pdf`,
        contentType: options.contentType ?? 'application/pdf',
        size: 10,
        key: `files/${organizationId}/${id}`,
        status: options.status ?? 'READY',
        createdAt: at(second),
        deletedAt: options.deletedAt,
      },
    });
  const sendFile = async (
    id: string,
    second: number,
    options: Parameters<typeof addFile>[2] = {}
  ) => {
    await sendMessage(`m-${id}`, second);
    return addFile(id, second, options);
  };
  const addCanvas = (id: string, title: string, second: number) =>
    prisma.canvas.create({
      data: {
        id: `${run}-${id}`,
        organizationId,
        roomId,
        title,
        createdById: userId,
        createdAt: at(second),
      },
    });
  const addLink = (
    messageId: string,
    url: string,
    position: number,
    second: number
  ) =>
    prisma.messageLink.create({
      data: {
        messageId: `${run}-${messageId}`,
        roomId,
        url,
        domain: new URL(url).hostname,
        position,
        createdAt: at(second),
      },
    });

  beforeAll(async () => {
    await prisma.user.create({
      data: { id: userId, name: 'Ada', email: `${userId}@test.local` },
    });
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: 'Acme',
        slug: `acme-${run}`,
        createdAt: new Date(),
      },
    });
    await prisma.room.createMany({
      data: [
        { id: roomId, organizationId, name: 'design' },
        { id: otherRoomId, organizationId, name: 'other' },
      ],
    });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  describe('filters and visibility', () => {
    beforeAll(async () => {
      await sendFile('doc', 1, { name: 'spec.pdf' });
      await sendFile('photo', 2, {
        name: 'logo.png',
        contentType: 'image/png',
      });
      await sendFile('clip', 3, { name: 'demo.mp4', contentType: 'video/mp4' });
      await addCanvas('plan', 'Launch plan', 4);
      await sendMessage('links', 5, {
        linkPreview: {
          url: 'https://news.test/story',
          siteName: null,
          title: 'Big Story',
          description: null,
          image: null,
        },
      });
      await addLink('links', 'https://news.test/story', 0, 5);
      await addLink('links', 'https://docs.test/a_b', 1, 5);

      // None of these may appear.
      await sendFile('pending', 6, { status: 'PENDING', name: 'pending.pdf' });
      await sendFile('removed', 6, {
        deletedAt: at(6),
        name: 'removed.pdf',
      });
      await addFile('loose', 6, { messageId: null, name: 'loose.pdf' });
      await sendMessage('gone', 6, { deletedAt: at(6) });
      await addFile('gone-file', 6, {
        messageId: `${run}-gone`,
        name: 'gone.pdf',
      });
      await addLink('gone', 'https://deleted.test', 0, 6);
      await prisma.canvas.create({
        data: {
          id: `${run}-deleted-canvas`,
          organizationId,
          roomId,
          title: 'Deleted canvas',
          createdAt: at(6),
          deletedAt: at(6),
        },
      });
      await sendMessage('elsewhere', 6, {}, otherRoomId);
      await addFile(
        'other-room',
        6,
        { messageId: `${run}-elsewhere`, name: 'other.pdf' },
        otherRoomId
      );
    });

    it('lists files, canvases, and links newest first, and leaves out what is not shared', async () => {
      expect(await labels()).toEqual([
        'link:https://docs.test/a_b',
        'link:https://news.test/story',
        'canvas:Launch plan',
        'file:demo.mp4',
        'file:logo.png',
        'file:spec.pdf',
      ]);
    });

    it('lists the same items oldest first when the sort is reversed', async () => {
      const newest = await labels();

      expect(await labels({ sort: 'oldest' })).toEqual([...newest].reverse());
    });

    it('keeps only images and videos for media', async () => {
      expect(await labels({ filter: 'media' })).toEqual([
        'file:demo.mp4',
        'file:logo.png',
      ]);
    });

    it('lists files with canvases, and no links, for files', async () => {
      expect(await labels({ filter: 'files' })).toEqual([
        'canvas:Launch plan',
        'file:demo.mp4',
        'file:logo.png',
        'file:spec.pdf',
      ]);
    });

    it('lists only links for links', async () => {
      expect(await labels({ filter: 'links' })).toEqual([
        'link:https://docs.test/a_b',
        'link:https://news.test/story',
      ]);
    });

    it('titles a link from the preview of its own url only', async () => {
      const links = (await list({ filter: 'links' })).items.flatMap(
        ({ entry }) => (entry.kind === 'link' ? [[entry.url, entry.title]] : [])
      );

      expect(links).toEqual([
        ['https://docs.test/a_b', null],
        ['https://news.test/story', 'Big Story'],
      ]);
    });

    it('fills in who shared each item', async () => {
      const { items } = await list();

      for (const { entry } of items) {
        if (entry.kind === 'file') {
          expect(entry.file.uploader.name).toBe('Ada');
        } else {
          expect(entry.sharedBy).toEqual({ id: userId, name: 'Ada' });
        }
      }
    });

    it('matches a file name, a canvas title, a link title, and a link url, ignoring case', async () => {
      expect(await labels({ query: 'SPEC' })).toEqual(['file:spec.pdf']);
      expect(await labels({ query: 'launch' })).toEqual(['canvas:Launch plan']);
      expect(await labels({ query: 'big story' })).toEqual([
        'link:https://news.test/story',
      ]);
      expect(await labels({ query: 'docs.test' })).toEqual([
        'link:https://docs.test/a_b',
      ]);
    });

    it('reads % and _ in a query as plain characters', async () => {
      expect(await labels({ query: 'a_b' })).toEqual([
        'link:https://docs.test/a_b',
      ]);
      expect(await labels({ query: 'a%b' })).toEqual([]);
      expect(await labels({ query: '%' })).toEqual([]);
    });

    it('applies the filter and the search together', async () => {
      expect(await labels({ filter: 'media', query: 'demo' })).toEqual([
        'file:demo.mp4',
      ]);
      expect(await labels({ filter: 'links', query: 'demo' })).toEqual([]);
    });
  });

  describe('paging', () => {
    it('pages 200 items with no duplicates or gaps, in both sorts', async () => {
      const paging = await prisma.room.create({
        data: { organizationId, name: 'paging' },
      });
      // Four items share each createdAt, so only the sort id keeps the order stable.
      const createdAt = (index: number) => at(Math.floor(index / 4));
      await prisma.message.createMany({
        data: Array.from({ length: 200 }, (_, index) => ({
          id: `${run}-p${index}`,
          roomId: paging.id,
          authorId: userId,
          clientId: `p${index}`,
          body: 'https://page.test',
          createdAt: createdAt(index),
        })),
      });
      await prisma.messageLink.createMany({
        data: Array.from({ length: 200 }, (_, index) => ({
          messageId: `${run}-p${index}`,
          roomId: paging.id,
          url: `https://page.test/${index}`,
          domain: 'page.test',
          position: 0,
          createdAt: createdAt(index),
        })),
      });

      for (const sort of ['newest', 'oldest'] as const) {
        const seen: StoredLibraryItem[] = [];
        let cursor: ListRoomLibraryQuery['cursor'] = null;
        for (;;) {
          const page = await repository.list({
            roomId: paging.id,
            filter: 'links',
            sort,
            cursor,
            limit: 30,
          });
          seen.push(...page.items);
          const last = page.items.at(-1);
          if (!page.hasMore || !last) break;
          cursor = { at: last.createdAt, id: last.sortId };
        }

        expect(new Set(seen.map((item) => item.sortId)).size).toBe(200);
        const keys = seen.map(
          (item) => `${item.createdAt.toISOString()}|${item.sortId}`
        );
        const sorted = [...keys].sort();
        expect(keys).toEqual(sort === 'oldest' ? sorted : sorted.reverse());
      }
    });

    it('reports a full page without more as the last page', async () => {
      const page = await list({ filter: 'media', limit: 2 });

      expect(page.items).toHaveLength(2);
      expect(page.hasMore).toBe(false);
    });
  });
});
