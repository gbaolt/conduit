import type { Prisma } from '@generated/prisma/client';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '@/infrastructure/database/prisma.service';

import {
  PrismaMessagesRepository,
  toMessage,
} from './prisma-messages.repository';

const row = (overrides: Partial<Prisma.MessageGetPayload<object>> = {}) => ({
  id: 'reply',
  roomId: 'room',
  authorId: 'author',
  clientId: 'client',
  parentId: 'root',
  issueId: null,
  alsoSentToChannel: false,
  body: 'reply',
  mentionedUserIds: [],
  mentionsChannel: false,
  mentionsHere: false,
  reactions: {},
  replyCount: 0,
  lastReplyAt: null,
  linkPreview: null,
  files: [],
  pinnedAt: null,
  pinnedById: null,
  editedAt: null,
  deletedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

function fixture() {
  const queryRaw = vi
    .fn<
      (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>
    >()
    .mockResolvedValue([{ txid: '1' }]);
  const tx = {
    $queryRaw: queryRaw,
    $executeRaw: vi.fn().mockResolvedValue(1),
    message: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn().mockResolvedValue(row()),
      update: vi.fn().mockResolvedValue(row()),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    activityItem: {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    messageLink: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    file: { updateManyAndReturn: vi.fn().mockResolvedValue([]) },
    issue: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const db = {
    $transaction: (run: (client: Prisma.TransactionClient) => unknown) =>
      run(tx as unknown as Prisma.TransactionClient),
  } as unknown as PrismaService;
  const repository = new PrismaMessagesRepository(db);
  const send = () =>
    repository.send({
      roomId: 'room',
      authorId: 'author',
      clientId: 'client',
      body: 'reply',
      parentId: 'root',
      mentions: { userIds: [], channel: false, here: false },
      items: () => [],
    });
  return { repository, tx, send, queryRaw };
}

describe('PrismaMessagesRepository issue threads', () => {
  it('projects the issue id on ordinary messages', () => {
    expect(toMessage(row({ issueId: 'issue' })).issueId).toBe('issue');
    expect(toMessage(row()).issueId).toBeNull();
  });

  it('inserts a reply after locking a live issue root', async () => {
    const f = fixture();
    f.queryRaw.mockResolvedValueOnce([{ deletedAt: null }]);

    await expect(f.send()).resolves.toMatchObject({ message: { id: 'reply' } });

    const [sql, rootId] = f.queryRaw.mock.calls[0]!;
    expect(sql.join('?')).toContain('FOR UPDATE');
    expect(sql.join('?')).toContain('"issueId" IS NOT NULL');
    expect(rootId).toBe('root');
    expect(f.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      f.tx.message.createMany.mock.invocationCallOrder[0]!
    );
  });

  it('refuses a reply when deletion commits while it waits for the root lock', async () => {
    const f = fixture();
    let releaseLock!: (rows: unknown[]) => void;
    const lock = new Promise<unknown[]>((resolve) => {
      releaseLock = resolve;
    });
    f.queryRaw.mockReturnValueOnce(lock);
    const sending = f.send();

    expect(f.tx.message.createMany).not.toHaveBeenCalled();
    releaseLock([{ deletedAt: new Date() }]);

    await expect(sending).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(f.tx.message.createMany).not.toHaveBeenCalled();
    expect(f.tx.activityItem.createMany).not.toHaveBeenCalled();
  });

  it('preserves normal reply insertion when the parent is not an issue root', async () => {
    const f = fixture();
    f.queryRaw.mockResolvedValueOnce([]);

    await expect(f.send()).resolves.toMatchObject({ message: { id: 'reply' } });
    expect(f.tx.message.createMany).toHaveBeenCalledOnce();
  });

  it('clears source links when a source message is soft deleted', async () => {
    const f = fixture();

    await f.repository.markDeleted('source');

    expect(f.tx.issue.updateMany).toHaveBeenCalledWith({
      where: { sourceMessageId: 'source' },
      data: { sourceMessageId: null },
    });
  });
});
