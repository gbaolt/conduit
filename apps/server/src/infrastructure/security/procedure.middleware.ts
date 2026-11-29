import { type ArcjetNest, detectBot, slidingWindow } from '@arcjet/nest';
import { CanvasIdInputSchema } from '@conduit/contract';
import { ORPCError, os } from '@orpc/server';
import type { Request } from 'express';

import type { User } from '@/infrastructure/auth/auth.config';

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
      arcjet: ArcjetNest;
      user?: User;
      organizationId?: string;
    }>()
    .middleware(async ({ context, next }, input) => {
      const client = context.arcjet.withRule(bots).withRule(limits);
      const decision = await client.protect(
        context.request,
        // Arcjet's type combines the characteristics of every possible rule.
        characteristicsOf(subject, context, input) as Parameters<
          typeof client.protect
        >[1]
      );

      if (decision.isErrored()) {
        console.warn('[arcjet] procedure decision errored', decision.reason);
      }

      if (decision.isDenied()) {
        if (decision.reason.isRateLimit()) {
          throw new ORPCError('TOO_MANY_REQUESTS', {
            message: 'Too many requests. Please try again later.',
          });
        }

        throw new ORPCError('FORBIDDEN', {
          message: 'Request blocked by security policy.',
        });
      }

      return next();
    });
}

/** Chain after `authorized`, which supplies `user`. `readAnonymous` is for signed-out procedures. */
export const arcjet = {
  read: security(300),
  write: security(40),
  // Three tabs at 20 appends and 10 awareness updates per second use 5,400/minute.
  collaboration: security(2_400, 'canvas', 7_200),
  heavyWrite: security(5),
  /** Chain after `workspaceMember`. For work that spends a shared provider quota, so it limits the workspace, not the member. */
  heavyWriteByWorkspace: security(10, 'workspace'),
  readAnonymous: security(30, 'ip'),
};
