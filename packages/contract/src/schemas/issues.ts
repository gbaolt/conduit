import { z } from 'zod';

const id = z.string().min(1).max(256);
const prefix = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z][A-Z0-9]{0,15}$/,
    'Use up to 16 letters or digits, starting with a letter.'
  );
const revision = z.number().int().positive();
const limit = z.number().int().min(1).max(100).default(30);
export const IssueStatusSchema = z.enum([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'DONE',
  'CANCELED',
]);
export const IssuePrioritySchema = z.enum([
  'NONE',
  'URGENT',
  'HIGH',
  'MEDIUM',
  'LOW',
]);
export type IssueStatus = z.infer<typeof IssueStatusSchema>;
export type IssuePriority = z.infer<typeof IssuePrioritySchema>;

const label = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export const IssueLabelSchema = label.extend({ id });
export type IssueLabel = z.infer<typeof IssueLabelSchema>;
const fields = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, 'Add a title.')
    .max(256, 'Use 256 characters or fewer.'),
  description: z.string().max(32000),
  status: IssueStatusSchema,
  priority: IssuePrioritySchema,
  assigneeId: id.nullable(),
  dueDate: z.iso.date().nullable(),
  labels: z
    .array(label)
    .max(50)
    .refine(
      (labels) =>
        new Set(labels.map((l) => l.name.toLowerCase())).size === labels.length,
      'Use each label only once.'
    ),
});
export const IssueFieldsSchema = fields.extend({
  description: fields.shape.description.default(''),
  status: IssueStatusSchema.default('BACKLOG'),
  priority: IssuePrioritySchema.default('NONE'),
  assigneeId: fields.shape.assigneeId.default(null),
  dueDate: fields.shape.dueDate.default(null),
  labels: fields.shape.labels.default([]),
});
export type IssueFields = z.infer<typeof IssueFieldsSchema>;
export const IssueSchema = fields.extend({
  id,
  roomId: id,
  number: revision,
  key: z.string(),
  creatorId: id,
  rootId: id,
  sourceMessageId: id.nullable(),
  revision,
  labels: z.array(IssueLabelSchema),
  rank: z.number().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Issue = z.infer<typeof IssueSchema>;
export const IssueEventSchema = z.object({
  issueId: id,
  revision,
  actorId: id,
  createdAt: z.coerce.date(),
  changes: z.record(
    z.string(),
    z.object({ before: z.unknown(), after: z.unknown() })
  ),
});
export type IssueEvent = z.infer<typeof IssueEventSchema>;
export type IssueChange = {
  kind: 'created' | 'updated' | 'deleted';
  roomId: string;
  issueId: string;
  rootId: string;
  revision: number;
  assignment?: { before: string | null; after: string | null };
};

export const EnableIssuesInputSchema = z.strictObject({ roomId: id, prefix });
export const GetIssueInputSchema = z.union([
  z.strictObject({ id }),
  z.strictObject({
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$/)
      .refine((value) => Number(value.split('-')[1]) <= 2147483647),
  }),
]);
export const IssueHistoryInputSchema = z.strictObject({
  id,
  cursor: revision.optional(),
  limit,
});
export const ListIssuesInputSchema = z
  .strictObject({
    scope: z.enum(['room', 'assigned', 'created', 'unassigned']),
    roomId: id.optional(),
    filters: z
      .strictObject({
        status: IssueStatusSchema.optional(),
        priority: IssuePrioritySchema.optional(),
        assigneeId: id.nullable().optional(),
        labelId: id.optional(),
        dueFrom: z.iso.date().optional(),
        dueTo: z.iso.date().optional(),
        query: z.string().trim().min(1).max(200).optional(),
      })
      .optional(),
    cursor: id.optional(),
    limit,
  })
  .refine(
    (input) => (input.scope === 'room') === (input.roomId !== undefined),
    'Only the room view requires a room ID.'
  );
export const PreviewIssueInputSchema = z.strictObject({
  roomId: id,
  sourceMessageId: id,
  fields: IssueFieldsSchema,
});
export const CreateIssueInputSchema = PreviewIssueInputSchema.extend({
  sourceMessageId: id.optional(),
  requestKey: id,
  confirmation: id.optional(),
}).refine(
  (input) => !input.confirmation || !!input.sourceMessageId,
  'A confirmation requires a source message.'
);
export const DeleteIssueInputSchema = z.strictObject({
  id,
  expectedRevision: revision,
});
export const UpdateIssueInputSchema = DeleteIssueInputSchema.extend({
  patch: fields
    .partial()
    .extend({
      position: z
        .union([
          z.strictObject({ beforeId: id }),
          z.strictObject({ afterId: id }),
          z.strictObject({ top: z.literal(true) }),
        ])
        .optional(),
    })
    .refine(
      (value) => value.position === undefined || value.status !== undefined,
      'Choose a destination status when moving an issue.'
    )
    .refine(
      (value) => Object.values(value).some((v) => v !== undefined),
      'Change at least one field.'
    ),
});
export type EnableIssuesInput = z.infer<typeof EnableIssuesInputSchema>;
export type GetIssueInput = z.infer<typeof GetIssueInputSchema>;
export type IssueHistoryInput = z.infer<typeof IssueHistoryInputSchema>;
export type ListIssuesInput = z.infer<typeof ListIssuesInputSchema>;
export type PreviewIssueInput = z.infer<typeof PreviewIssueInputSchema>;
export type CreateIssueInput = z.infer<typeof CreateIssueInputSchema>;
export type DeleteIssueInput = z.infer<typeof DeleteIssueInputSchema>;
export type UpdateIssueInput = z.infer<typeof UpdateIssueInputSchema>;

export const issueErrors = {
  NOT_FOUND: { status: 404, message: 'Issue or channel not found.' },
  FORBIDDEN: { status: 403, message: 'You cannot do that in this room.' },
  CHANNEL_ARCHIVED: { status: 409, message: 'This channel is archived.' },
  ISSUE_PREFIX_TAKEN: {
    status: 409,
    message: 'Choose an available prefix. Existing prefixes cannot change.',
    data: z.object({ field: z.literal('prefix') }),
  },
  ISSUE_CONFLICT: {
    status: 409,
    message: 'This issue changed. Review the latest version.',
    data: z.object({ current: IssueSchema }),
  },
  INVALID_ASSIGNEE: {
    status: 400,
    message: 'Choose someone who can read this channel.',
  },
  ISSUES_DISABLED: {
    status: 409,
    message: 'Enable Issues in this channel first.',
  },
  REQUEST_KEY_REUSED: {
    status: 409,
    message: 'This request key was used for another issue.',
  },
  PREVIEW_REQUIRED: {
    status: 409,
    message: 'Preview the issue again before posting.',
  },
  TAB_LIMIT_REACHED: {
    status: 409,
    message: 'This channel has reached its tab limit.',
  },
  INVALID_LABEL: {
    status: 400,
    message: 'Choose a valid label for this channel.',
  },
  INVALID_POSITION: {
    status: 400,
    message: 'Choose an issue in the destination status and channel.',
  },
} as const;
