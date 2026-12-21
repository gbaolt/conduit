import { contract, issueErrors, IssueSchema } from '@conduit/contract';
import { OpenAPIHandler } from '@orpc/openapi/fetch';
import { createProcedureClient, implement, ORPCError } from '@orpc/server';
import { describe, expect, it } from 'vitest';

import { channelError } from '@/channels/domain/channel-errors';
import { issueError } from '@/issues/domain/issue-errors';
import { DomainError } from '@/shared/domain/domain-error';

import { contractErrorStatusMap, translateErrors } from './errors';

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

  it('returns HTTP 409 for ISSUE_CONFLICT on update and delete and matches every declared issue error status', async () => {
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
    const router = {
      issues: {
        update: implement(contract.issues.update).handler(() => {
          throw issueError('ISSUE_CONFLICT', { current });
        }),
        delete: implement(contract.issues.delete).handler(() => {
          throw issueError('ISSUE_CONFLICT', { current });
        }),
        enable: implement(contract.issues.enable).handler(({ input }) => {
          const code = input.roomId as keyof typeof issueErrors;
          if (code === 'ISSUE_CONFLICT') throw issueError(code, { current });
          if (code === 'ISSUE_PREFIX_TAKEN')
            throw issueError(code, { field: 'prefix' });
          throw issueError(code);
        }),
      },
    };
    const handler = new OpenAPIHandler(router, {
      clientInterceptors: [translateErrors],
      errorStatusMap: contractErrorStatusMap,
    });

    const patchResult = await handler.handle(
      new Request('http://localhost/issues/i', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: 1,
          patch: { title: 'Stale edit' },
        }),
      }),
      { context: {} as never }
    );
    expect(patchResult.matched).toBe(true);
    expect(patchResult.response?.status).toBe(409);
    await expect(patchResult.response?.json()).resolves.toMatchObject({
      code: 'ISSUE_CONFLICT',
      defined: true,
      message: 'This issue changed. Review the latest version.',
      data: { current: { id: 'i', revision: 2 } },
    });

    const deleteResult = await handler.handle(
      new Request('http://localhost/issues/i', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedRevision: 1 }),
      }),
      { context: {} as never }
    );
    expect(deleteResult.matched).toBe(true);
    expect(deleteResult.response?.status).toBe(409);
    await expect(deleteResult.response?.json()).resolves.toMatchObject({
      code: 'ISSUE_CONFLICT',
      defined: true,
      message: 'This issue changed. Review the latest version.',
    });

    for (const [code, definition] of Object.entries(issueErrors)) {
      const result = await handler.handle(
        new Request('http://localhost/issues/enable', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ roomId: code, prefix: 'ENG' }),
        }),
        { context: {} as never }
      );
      expect(result.matched, code).toBe(true);
      expect(result.response?.status, code).toBe(definition.status);
    }
  });
});
