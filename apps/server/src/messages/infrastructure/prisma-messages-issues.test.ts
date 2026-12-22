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
    savedMessage: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    file: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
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
  it('projects the issue id and assignee id on ordinary messages', () => {
    expect(
      toMessage({
        ...row({ issueId: 'issue' }),
        issue: { assigneeId: 'assignee-1' },
      })
    ).toMatchObject({ issueId: 'issue', issueAssigneeId: 'assignee-1' });
    expect(toMessage(row())).toMatchObject({
      issueId: null,
      issueAssigneeId: null,
    });
  });

  it('preserves normal reply insertion when the parent is not an issue root', async () => {
    const f = fixture();
    f.queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([row()])
      .mockResolvedValueOnce([{ txid: '1' }]);

    await expect(f.send()).resolves.toMatchObject({
      message: { id: 'reply' },
      txid: '1',
    });
    expect(f.tx.message.update).toHaveBeenCalledWith({
      where: { id: 'root' },
      data: { replyCount: { increment: 1 }, lastReplyAt: new Date(0) },
    });
  });

  it('clears source links when a source message is soft deleted', async () => {
    const f = fixture();

    await f.repository.markDeleted('source');

    expect(f.tx.issue.updateMany).toHaveBeenCalledWith({
      where: { sourceMessage: { roomId: 'room', id: 'source' } },
      data: { sourceMessageId: null },
    });
  });
});
