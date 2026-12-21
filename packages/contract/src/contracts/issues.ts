import { oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';

import {
  issueErrors,
  IssueSchema,
  IssueEventSchema,
  IssueFieldsSchema,
  CreateIssueInputSchema,
  PreviewIssueInputSchema,
  GetIssueInputSchema,
  ListIssuesInputSchema,
  IssueHistoryInputSchema,
  EnableIssuesInputSchema,
  UpdateIssueInputSchema,
  DeleteIssueInputSchema,
} from '@/schemas/issues';

const procedure = oc.errors(issueErrors);
export const issuesContract = {
  enable: procedure
    .meta(openapi({ method: 'POST', path: '/issues/enable' }))
    .input(EnableIssuesInputSchema)
    .output(EnableIssuesInputSchema),
  get: procedure
    .meta(openapi({ method: 'POST', path: '/issues/get' }))
    .input(GetIssueInputSchema)
    .output(IssueSchema),
  list: procedure
    .meta(openapi({ method: 'POST', path: '/issues/list' }))
    .input(ListIssuesInputSchema)
    .output(
      z.object({
        issues: z.array(IssueSchema),
        nextCursor: z.string().nullable(),
      })
    ),
  history: procedure
    .meta(openapi({ method: 'POST', path: '/issues/history' }))
    .input(IssueHistoryInputSchema)
    .output(
      z.object({
        events: z.array(IssueEventSchema),
        nextCursor: z.number().nullable(),
      })
    ),
  preview: procedure
    .meta(openapi({ method: 'POST', path: '/issues/preview' }))
    .input(PreviewIssueInputSchema)
    .output(
      z.object({
        roomId: z.string(),
        fields: IssueFieldsSchema,
        confirmation: z.string(),
      })
    ),
  create: procedure
    .meta(openapi({ method: 'POST', path: '/issues' }))
    .input(CreateIssueInputSchema)
    .output(IssueSchema),
  update: procedure
    .meta(openapi({ method: 'PATCH', path: '/issues/{id}' }))
    .input(UpdateIssueInputSchema)
    .output(IssueSchema),
  delete: procedure
    .meta(openapi({ method: 'DELETE', path: '/issues/{id}' }))
    .input(DeleteIssueInputSchema)
    .output(IssueSchema.pick({ id: true, revision: true, rootId: true })),
};
