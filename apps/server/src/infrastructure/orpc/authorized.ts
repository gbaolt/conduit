import { performance } from 'node:perf_hooks';

import { ORPCError, os } from '@orpc/server';
import type { Response } from 'express';

import { auth } from '@/infrastructure/auth/auth.config';

export function appendServerTiming(
  response: Response | undefined,
  name: string,
  durationMs: number
) {
  if (!response || response.headersSent) return;
  const entry = `${name};dur=${durationMs.toFixed(1)}`;
  const existing = response.getHeader('Server-Timing');
  if (typeof existing === 'string' && existing.length > 0) {
    response.setHeader('Server-Timing', `${existing}, ${entry}`);
  } else if (Array.isArray(existing) && existing.length > 0) {
    response.setHeader('Server-Timing', `${existing.join(', ')}, ${entry}`);
  } else {
    response.setHeader('Server-Timing', entry);
  }
}

export const authorized = os
  .$context<{ headers: Headers; response?: Response }>()
  .middleware(async ({ context, next }) => {
    const start = performance.now();
    const result = await auth.api.getSession({ headers: context.headers });
    appendServerTiming(context.response, 'auth', performance.now() - start);

    if (!result) {
      throw new ORPCError('UNAUTHORIZED', {
        message: 'Authentication required',
      });
    }

    return next({
      context: {
        user: result.user,
        session: result.session,
      },
    });
  });
