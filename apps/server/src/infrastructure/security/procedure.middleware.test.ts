import { once } from 'node:events';

import {
  ArcjetAllowDecision,
  type ArcjetDecision,
  ArcjetDenyDecision,
  type ArcjetNest,
  ArcjetRateLimitReason,
  ArcjetReason,
  ArcjetShieldReason,
} from '@arcjet/nest';
import { ExpressAdapter } from '@nestjs/platform-express';
import { call, ORPCError, os } from '@orpc/server';
import type { Express, Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Session, User } from '@/infrastructure/auth/auth.config';
import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

import { arcjet } from './procedure.middleware';

const secret = 'test-only-ssr-secret-0123456789abcdef';
const user: User = {
  id: 'verified-user',
  name: 'SSR user',
  email: 'ssr@example.test',
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function arcjetClient(
  decision: ArcjetDecision = new ArcjetAllowDecision({
    ttl: 0,
    reason: new ArcjetReason(),
    results: [],
  })
) {
  const protect = vi.fn<ArcjetNest['protect']>().mockResolvedValue(decision);
  const client: ArcjetNest = { protect, withRule: () => client };
  const withRule = vi.spyOn(client, 'withRule');
  return { client, protect, withRule };
}

async function invoke({
  client,
  authenticated = true,
  token = secret,
  anonymous = false,
}: {
  client: ArcjetNest;
  authenticated?: boolean;
  token?: string;
  anonymous?: boolean;
}) {
  const procedure = os
    .$context<{ request: Request; arcjet: ArcjetNest; user?: User }>()
    .use(anonymous ? arcjet.readAnonymous : arcjet.read)
    .handler(() => 'ok');
  const app: Express = new ExpressAdapter().getInstance();
  app.get('/', (request, response) => {
    void call(procedure, undefined, {
      context: {
        request,
        arcjet: client,
        user: authenticated ? user : undefined,
      },
    }).then(
      (value) => response.json(value),
      (error: unknown) =>
        response
          .status(500)
          .json({ code: error instanceof ORPCError ? error.code : 'UNKNOWN' })
    );
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected TCP address');
    return await fetch(`http://127.0.0.1:${address.port}`, {
      headers: { 'x-conduit-ssr-secret': token, 'user-agent': 'node' },
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

afterEach(() => vi.unstubAllEnvs());

describe('Arcjet SSR protection', () => {
  it.each([undefined, '', 'too-short'])(
    'runs with bot protection when the shared secret is unavailable (%j)',
    async (configured) => {
      vi.stubEnv('ORPC_SSR_SECRET', configured);
      const { client, withRule } = arcjetClient();
      expect((await invoke({ client })).status).toBe(200);
      expect(withRule).toHaveBeenCalledWith([
        expect.objectContaining({ type: 'BOT' }),
      ]);
    }
  );

  it('exempts trusted SSR bots, keeps the user limit, and does not send the secret to Arcjet', async () => {
    vi.stubEnv('ORPC_SSR_SECRET', secret);
    const { client, protect, withRule } = arcjetClient();
    expect((await invoke({ client })).status).toBe(200);
    expect(withRule).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({
        type: 'RATE_LIMIT',
        characteristics: ['userId'],
        max: 300,
      }),
    ]);
    expect(protect).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.not.objectContaining({
          'x-conduit-ssr-secret': expect.anything(),
        }),
      }),
      { userId: 'verified-user' }
    );
  });

  it.each([
    { authenticated: false },
    { token: 'forged' },
    { anonymous: true, authenticated: false },
  ])('retains bot checks for untrusted requests (%j)', async (options) => {
    vi.stubEnv('ORPC_SSR_SECRET', secret);
    const { client, withRule } = arcjetClient();
    await invoke({ client, ...options });
    expect(withRule).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'BOT' }),
    ]);
  });

  it.each([
    {
      reason: new ArcjetRateLimitReason({
        max: 300,
        remaining: 0,
        reset: 60,
        window: 60,
      }),
      code: 'TOO_MANY_REQUESTS',
    },
    {
      reason: new ArcjetShieldReason({ shieldTriggered: true }),
      code: 'FORBIDDEN',
    },
  ])('still enforces $code for trusted SSR', async ({ reason, code }) => {
    vi.stubEnv('ORPC_SSR_SECRET', secret);
    const { client } = arcjetClient(
      new ArcjetDenyDecision({ ttl: 0, reason, results: [] })
    );
    const response = await invoke({ client });
    expect(await response.json()).toEqual({ code });
  });
});

describe('arcjet.writeWithWorkspace', () => {
  async function invokeWriteWithWorkspace({
    client,
    activeOrganizationId = 'org-1',
    role = 'member',
  }: {
    client: ArcjetNest;
    activeOrganizationId?: string | null;
    role?: 'owner' | 'admin' | 'member' | null;
  }) {
    const findRole = vi
      .fn<WorkspaceMembersRepository['findRole']>()
      .mockResolvedValue(role);
    const procedure = os
      .$context<{
        request: Request;
        response?: Response;
        arcjet: ArcjetNest;
        user: User;
        session: Session['session'];
        workspaceMembers: WorkspaceMembersRepository;
      }>()
      .use(arcjet.writeWithWorkspace)
      .handler(({ context }) => ({
        organizationId: context.organizationId,
        workspaceRole: context.workspaceRole,
      }));

    const app: Express = new ExpressAdapter().getInstance();
    app.post('/', (request, response) => {
      void call(procedure, undefined, {
        context: {
          request,
          response,
          arcjet: client,
          user,
          session: {
            id: 's1',
            userId: user.id,
            token: 't1',
            expiresAt: new Date(Date.now() + 60_000),
            createdAt: new Date(),
            updatedAt: new Date(),
            activeOrganizationId,
          },
          workspaceMembers: {
            findRole,
          } as unknown as WorkspaceMembersRepository,
        },
      }).then(
        (value) => response.json(value),
        (error: unknown) =>
          response.status(500).json({
            code: error instanceof ORPCError ? error.code : 'UNKNOWN',
            message: error instanceof ORPCError ? error.message : '',
          })
      );
    });

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected TCP address');
      const response = await fetch(`http://127.0.0.1:${address.port}`, {
        method: 'POST',
      });
      return { response, findRole };
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  }

  it('enforces the write tier in parallel with workspace membership and appends Server-Timing', async () => {
    const { client, withRule } = arcjetClient();
    const { response, findRole } = await invokeWriteWithWorkspace({ client });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      organizationId: 'org-1',
      workspaceRole: 'member',
    });
    expect(findRole).toHaveBeenCalledExactlyOnceWith('org-1', user.id);
    expect(withRule).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'RATE_LIMIT',
        characteristics: ['userId'],
        max: 40,
      }),
    ]);
    const timing = response.headers.get('server-timing') ?? '';
    expect(timing).toContain('arcjet;dur=');
    expect(timing).toContain('member;dur=');
  });

  it('preserves Arcjet error precedence when both Arcjet denies and workspace membership is missing', async () => {
    const { client } = arcjetClient(
      new ArcjetDenyDecision({
        ttl: 0,
        reason: new ArcjetRateLimitReason({
          max: 40,
          remaining: 0,
          reset: 60,
          window: 60,
        }),
        results: [],
      })
    );
    const { response } = await invokeWriteWithWorkspace({
      client,
      role: null,
    });

    expect(await response.json()).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many requests. Please try again later.',
    });
  });

  it('rejects non-members with FORBIDDEN when Arcjet allows', async () => {
    const { client } = arcjetClient();
    const { response } = await invokeWriteWithWorkspace({
      client,
      role: null,
    });

    expect(await response.json()).toEqual({
      code: 'FORBIDDEN',
      message: 'Choose a workspace you belong to.',
    });
  });
});
