import type { ArcjetNest } from '@arcjet/nest';
import type { ExecutionContext } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';

import type { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';

export type ORPCContext = {
  request: Request;
  response: Response;
  /** The request's headers as web `Headers`, the form Better Auth's API takes. */
  headers: Headers;
  arcjet: ArcjetNest;
  workspaceMembers: WorkspaceMembersRepository;
};

/* eslint-disable @typescript-eslint/no-empty-object-type -- module augmentation can only merge through `extends`. */
declare module '@orpc/server' {
  interface DefaultInitialContext extends ORPCContext {}
}

declare module '@orpc/nest' {
  interface ORPCGlobalContext extends ORPCContext {}
}
/* eslint-enable @typescript-eslint/no-empty-object-type */

export function createORPCContext(
  executionContext: object,
  dependencies: Omit<ORPCContext, 'request' | 'response' | 'headers'>
): ORPCContext {
  const http = (executionContext as ExecutionContext).switchToHttp();
  const request = http.getRequest<Request>();
  const response = http.getResponse<Response>();
  return {
    request,
    response,
    headers: fromNodeHeaders(request.headers),
    ...dependencies,
  };
}
