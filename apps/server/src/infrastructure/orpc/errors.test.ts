import { contract, IssueSchema } from '@conduit/contract';
import { createProcedureClient, implement, ORPCError } from '@orpc/server';
import { describe, expect, it } from 'vitest';

import { channelError } from '@/channels/domain/channel-errors';
import { issueError } from '@/issues/domain/issue-errors';
import { DomainError } from '@/shared/domain/domain-error';

import { translateErrors } from './errors';

describe('translateErrors', () => {
  it('returns the current issue only on an authorized revision conflict', async () => {
    const current = IssueSchema.parse({
      id: 'i',
      roomId: 'r',
      number: 1,
      key: 'ENG-1',
      revision: 2,
      title: 'Updated',
      description: '',
      status: 'TODO',
      priority: 'NONE',
      creatorId: 'user',
      rootId: 'root',
      sourceMessageId: null,
      assigneeId: null,
      dueDate: null,
      labels: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const procedure = implement(contract.issues.delete).handler(({ input }) => {
      if (input.id === current.id)
        throw issueError('ISSUE_CONFLICT', { current });
      throw new DomainError('NOT_FOUND', 'Not found.', { current });
    });
    const client = createProcedureClient(procedure, {
      context: {} as never,
      interceptors: [translateErrors],
    });
    await expect(
      client({ id: 'i', expectedRevision: 1 })
    ).rejects.toMatchObject({
      code: 'ISSUE_CONFLICT',
      defined: true,
      data: { current },
    });
    await expect(
      client({ id: 'private', expectedRevision: 1 })
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      defined: true,
      data: undefined,
    });
  });

  it('preserves the prefix field on a defined reservation conflict', async () => {
    const procedure = implement(contract.issues.enable).handler(() => {
      throw issueError('ISSUE_PREFIX_TAKEN', { field: 'prefix' });
    });
    const client = createProcedureClient(procedure, {
      context: {} as never,
      interceptors: [translateErrors],
    });
    await expect(client({ roomId: 'c1', prefix: 'ENG' })).rejects.toMatchObject(
      {
        code: 'ISSUE_PREFIX_TAKEN',
        defined: true,
        data: { field: 'prefix' },
      }
    );
  });

  it('turns a domain error into the contract error the client expects', async () => {
    const procedure = implement(contract.rooms.get).handler(() => {
      throw channelError('NOT_FOUND', 'Gone.');
    });
    const client = createProcedureClient(procedure, {
      context: {} as never,
      interceptors: [translateErrors],
    });

    const error = await client({ roomId: 'c1' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ORPCError);
    const { code, message, defined } = error as ORPCError<string, unknown>;
    expect({ code, message, defined }).toEqual({
      code: 'NOT_FOUND',
      message: 'Gone.',
      defined: true,
    });
  });
});
