import { performance } from 'node:perf_hooks';

import { type ArcjetNest, detectBot, slidingWindow } from '@arcjet/nest';
import { CanvasIdInputSchema } from '@conduit/contract';
import { Logger } from '@nestjs/common';
import { ORPCError, os } from '@orpc/server';
import type { Request, Response } from 'express';

import type { Session, User } from '@/infrastructure/auth/auth.config';
import { appendServerTiming } from '@/infrastructure/orpc/authorized';
import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

import { isTrustedSsrRequest } from './ssr-trust';

const logger = new Logger('ArcjetProcedure');

const bots = detectBot({
  mode: 'LIVE',
  allow: ['CATEGORY:SEARCH_ENGINE', 'CATEGORY:PREVIEW', 'CATEGORY:MONITOR'],
});

type Subject = 'user' | 'ip' | 'workspace' | 'canvas';

const CHARACTERISTICS = {
  user: ['userId'],
  ip: ['ip.src'],
  workspace: ['workspaceId'],
  canvas: ['userId', 'canvasId'],
} as const satisfies Record<Subject, readonly string[]>;

function characteristicsOf(
  subject: Subject,
  context: { user?: User; organizationId?: string },
  input: unknown
) {
  if (subject === 'workspace') {
    return { workspaceId: context.organizationId ?? '' };
  }
  const user = context.user ? { userId: context.user.id } : {};
  if (subject === 'canvas') {
    const canvas = CanvasIdInputSchema.safeParse(input);
    return { ...user, canvasId: canvas.data?.canvasId || '(missing canvasId)' };
  }
  return user;
}

// One protect() per request so bot detection and the tier's limits share a call.
// An anonymous tier has no user, so it limits by IP. A workspace tier chains after `workspaceMember`.
function rateLimit(maxPerMinute: number, subject: Subject) {
  return slidingWindow({
    mode: 'LIVE',
    characteristics: [...CHARACTERISTICS[subject]],
    interval: '1m',
    max: maxPerMinute,
  });
}

async function enforceArcjet(
  limits: ReturnType<typeof rateLimit>[number][],
  subject: Subject,
  context: {
    request: Request;
    response?: Response;
    arcjet: ArcjetNest;
    user?: User;
    organizationId?: string;
  },
  input: unknown
) {
  const start = performance.now();
  const headers = { ...context.request.headers };
  const token = headers['x-conduit-ssr-secret'];
  const trustedSsr = isTrustedSsrRequest({
    token,
    secret: process.env.ORPC_SSR_SECRET,
    userId: context.user?.id,
  });
  const client = (
    trustedSsr ? context.arcjet : context.arcjet.withRule(bots)
  ).withRule(limits);
  delete headers['x-conduit-ssr-secret'];
  const decision = await client.protect(
    token === undefined
      ? context.request
      : {
          headers,
          method: context.request.method,
          url: context.request.url,
          body: context.request.body,
          ip: context.request.ip,
          protocol: context.request.protocol,
          host: context.request.host,
          socket: context.request.socket,
        },
    // Arcjet's type combines the characteristics of every possible rule.
    characteristicsOf(subject, context, input) as Parameters<
      typeof client.protect
    >[1]
  );
  appendServerTiming(context.response, 'arcjet', performance.now() - start);

  if (decision.isErrored()) {
    console.warn('[arcjet] procedure decision errored', decision.reason);
  }

  if (decision.isDenied()) {
    logger.warn({
      event: 'procedure_denied',
      reason: decision.reason.type,
      trustedSsr,
      results: decision.results.map((result) => ({
        conclusion: result.conclusion,
        reason: result.reason.type,
        state: result.state,
      })),
    });
    if (decision.reason.isRateLimit()) {
      throw new ORPCError('TOO_MANY_REQUESTS', {
        message: 'Too many requests. Please try again later.',
      });
    }

    throw new ORPCError('FORBIDDEN', {
      message: 'Request blocked by security policy.',
    });
  }
}

function security(
  maxPerMinute: number,
  subject: Subject = 'user',
  additionalUserLimit?: number
) {
  const limits = [
    ...rateLimit(maxPerMinute, subject),
    ...(additionalUserLimit ? rateLimit(additionalUserLimit, 'user') : []),
  ];

  return os
    .$context<{
      request: Request;
      response?: Response;
      arcjet: ArcjetNest;
      user?: User;
      organizationId?: string;
    }>()
    .middleware(async ({ context, next }, input) => {
      await enforceArcjet(limits, subject, context, input);
      return next();
    });
}

function withWorkspace(
  limits: ReturnType<typeof rateLimit>[number][],
  subject: Subject
) {
  return os
    .$context<{
      request: Request;
      response?: Response;
      arcjet: ArcjetNest;
      user: User;
      session: Session['session'];
      workspaceMembers: WorkspaceMembersRepository;
    }>()
    .middleware(async ({ context, next }, input) => {
      const organizationId = context.session.activeOrganizationId;
      const memberStart = performance.now();
      const [arcjetOutcome, workspaceRole] = await Promise.all([
        enforceArcjet(limits, subject, context, input).then(
          () => null,
          (error: unknown) => error
        ),
        organizationId
          ? context.workspaceMembers
              .findRole(organizationId, context.user.id)
              .finally(() => {
                appendServerTiming(
                  context.response,
                  'member',
                  performance.now() - memberStart
                );
              })
          : Promise.resolve(null),
      ]);

      if (arcjetOutcome) throw arcjetOutcome;
      if (!organizationId || !workspaceRole) {
        throw new ORPCError('FORBIDDEN', {
          message: 'Choose a workspace you belong to.',
        });
      }

      return next({ context: { organizationId, workspaceRole } });
    });
}

/** Chain after `authorized`, which supplies `user`. `readAnonymous` is for signed-out procedures. */
export const arcjet = {
  read: security(300),
  write: security(40),
  /** Runs `write` and `workspaceMember` in parallel, cutting one DB RTT off hot writes. */
  writeWithWorkspace: withWorkspace(rateLimit(40, 'user'), 'user'),
  // Three tabs at 20 appends and 10 awareness updates per second use 5,400/minute.
  collaboration: security(2_400, 'canvas', 7_200),
  /** Runs `collaboration` and `workspaceMember` in parallel, cutting one DB RTT off hot canvas writes. */
  collaborationWithWorkspace: withWorkspace(
    [...rateLimit(2_400, 'canvas'), ...rateLimit(7_200, 'user')],
    'canvas'
  ),
  heavyWrite: security(5),
  /** Chain after `workspaceMember`. For work that spends a shared provider quota, so it limits the workspace, not the member. */
  heavyWriteByWorkspace: security(10, 'workspace'),
  readAnonymous: security(30, 'ip'),
};
