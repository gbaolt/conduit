import { createProcedureClient, ORPCError, os } from '@orpc/server';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/infrastructure/auth/auth.config';

import { authorized } from './authorized';

type SessionResult = Awaited<ReturnType<typeof auth.api.getSession>>;

const fakeSession = {
  user: {
    id: 'user-1',
    name: 'Alice',
    email: 'alice@example.com',
    emailVerified: true,
    image: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  },
  session: {
    id: 'sess-1',
    userId: 'user-1',
    token: 'tok-1',
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ipAddress: null,
    userAgent: null,
    activeOrganizationId: null,
  },
} satisfies NonNullable<SessionResult>;

function createTestProcedure() {
  return os
    .$context<{
      headers: Headers;
      request?: Request & { session?: SessionResult };
      response?: Response;
    }>()
    .use(authorized)
    .handler(({ context }) => ({
      userId: context.user.id,
      sessionId: context.session.id,
    }));
}

describe('authorized middleware', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reuses request.session populated by AuthGuard without calling auth.api.getSession', async () => {
    const getSession = vi.spyOn(auth.api, 'getSession');
    const request = { session: fakeSession } as unknown as Request & {
      session?: SessionResult;
    };
    const client = createProcedureClient(createTestProcedure(), {
      context: { headers: new Headers(), request },
    });

    await expect(client()).resolves.toEqual({
      userId: 'user-1',
      sessionId: 'sess-1',
    });
    expect(getSession).not.toHaveBeenCalled();
  });

  it('throws UNAUTHORIZED when request.session is null without calling auth.api.getSession', async () => {
    const getSession = vi.spyOn(auth.api, 'getSession');
    const request = { session: null } as unknown as Request & {
      session?: SessionResult;
    };
    const client = createProcedureClient(createTestProcedure(), {
      context: { headers: new Headers(), request },
    });

    const error = await client().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Authentication required',
    });
    expect(getSession).not.toHaveBeenCalled();
  });

  it('falls back to auth.api.getSession when request.session is undefined or request is omitted', async () => {
    const getSession = vi
      .spyOn(auth.api, 'getSession')
      .mockResolvedValue(fakeSession);

    const request = { session: undefined } as unknown as Request & {
      session?: SessionResult;
    };
    const withUndefined = createProcedureClient(createTestProcedure(), {
      context: { headers: new Headers({ cookie: 'a=1' }), request },
    });
    await expect(withUndefined()).resolves.toEqual({
      userId: 'user-1',
      sessionId: 'sess-1',
    });

    const withoutRequest = createProcedureClient(createTestProcedure(), {
      context: { headers: new Headers({ cookie: 'a=2' }) },
    });
    await expect(withoutRequest()).resolves.toEqual({
      userId: 'user-1',
      sessionId: 'sess-1',
    });

    expect(getSession).toHaveBeenCalledTimes(2);
  });
});
