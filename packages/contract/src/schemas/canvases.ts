import { z } from 'zod';

import { MessageBodySchema } from '@/lib/message-body';
import { RoomKindSchema } from '@/schemas/rooms';
import { MessageHitSchema } from '@/schemas/search';
import { SUMMARY_MESSAGES_MAX } from '@/schemas/summaries';

export const CANVAS_TITLE_MAX = 200;
/** The title a canvas gets when it is created or renamed without one. */
export const CANVAS_UNTITLED = 'Untitled';
export const CANVAS_MARKDOWN_MAX = 200_000;
/** Characters of the serialized editor state, under the API's 2 MB body limit. */
export const CANVAS_SNAPSHOT_MAX = 1_500_000;
export const CANVAS_SHARE_MAX = 50;
export const CANVAS_QUOTE_MAX = 1000;
export const CANVAS_EMBEDS_MAX = 50;
export const CANVAS_VERSION_LABEL_MAX = 100;
export const CANVAS_VERSIONS_PAGE_MAX = 100;
export const CANVAS_ICON_MAX = 16;
export const CANVAS_LINK_EXCERPT_MAX = 200;

export const CANVAS_COVER_PRESETS = [
  'sunset',
  'ocean',
  'forest',
  'lavender',
  'rose',
  'amber',
  'slate',
  'mint',
] as const;
export const CanvasCoverPresetSchema = z.enum(CANVAS_COVER_PRESETS);
export type CanvasCoverPreset = z.infer<typeof CanvasCoverPresetSchema>;

/** What a person a standalone canvas is shared with may do: edit it, or only read it. */
export const CanvasRoleSchema = z.enum(['editor', 'viewer']);
export type CanvasRole = z.infer<typeof CanvasRoleSchema>;

/** What the viewer may do with a canvas, decided by `canvasPolicy`. */
export const CanvasAccessSchema = z.object({
  edit: z.boolean(),
  comment: z.boolean(),
  manageSharing: z.boolean(),
  delete: z.boolean(),
});
export type CanvasAccess = z.infer<typeof CanvasAccessSchema>;

export const CanvasSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  /** The channel or DM it lives in, or null for a standalone canvas. */
  roomId: z.string().nullable(),
  roomKind: RoomKindSchema.nullable(),
  /** The channel's name. Null for a DM, which shows no name. */
  roomName: z.string().nullable(),
  title: z.string(),
  /** One emoji, as typed. */
  icon: z.string().nullable(),
  coverPreset: CanvasCoverPresetSchema.nullable(),
  createdById: z.string().nullable(),
  updatedByName: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  access: CanvasAccessSchema,
});
export type Canvas = z.infer<typeof CanvasSchema>;

export const CanvasIssueEmbedSchema = z.strictObject({
  type: z.literal('issue-embed'),
  version: z.literal(1),
  format: z.enum(['', 'left', 'start', 'center', 'right', 'end', 'justify']),
  issueId: z.string().min(1),
});
export type CanvasIssueEmbed = z.infer<typeof CanvasIssueEmbedSchema>;

function hasReferenceOnlyIssueEmbeds(snapshot: Record<string, unknown>) {
  const pending: unknown[] = [snapshot];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object') continue;
    if (
      'type' in value &&
      value.type === 'issue-embed' &&
      !CanvasIssueEmbedSchema.safeParse(value).success
    ) {
      return false;
    }
    for (const child of Object.values(value)) pending.push(child);
  }
  return true;
}

/** The Lexical editor state, as `editorState.toJSON()` returns it. */
export const CanvasSnapshotSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (snapshot) => JSON.stringify(snapshot).length <= CANVAS_SNAPSHOT_MAX,
    'This canvas is too large to save.'
  )
  .refine(
    hasReferenceOnlyIssueEmbeds,
    'Issue embeds may only store a reference.'
  );

export const CanvasDocumentSchema = CanvasSchema.extend({
  snapshotJson: z.record(z.string(), z.unknown()).nullable(),
  markdown: z.string(),
});
export type CanvasDocument = z.infer<typeof CanvasDocumentSchema>;

export const CanvasIdInputSchema = z.object({ canvasId: z.string() });

const CanvasYjsClientIdInputSchema = CanvasIdInputSchema.extend({
  clientId: z
    .string()
    .regex(/^(0|[1-9]\d{0,9})$/)
    .refine(
      (value) => Number(value) <= 0xffff_ffff,
      'Expected an unsigned 32-bit client ID.'
    ),
});

export const CanvasYjsWatermarkSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,18})$/)
  .refine(
    (value) => value.length < 19 || value <= '9223372036854775807',
    'Expected a non-negative PostgreSQL bigint.'
  );

export const CanvasYjsCheckpointSchema = z.object({
  yjsState: z.base64().nullable(),
  yjsWatermark: CanvasYjsWatermarkSchema,
});

export const OpenCanvasYjsResultSchema = CanvasYjsCheckpointSchema;
export type OpenCanvasYjsResult = z.infer<typeof OpenCanvasYjsResultSchema>;

export const CANVAS_YJS_UPDATE_MAX_BYTES = 256 * 1024;

/**
 * The first text of a canvas goes out whole, since a tab that closed after a part of it would leave a canvas that
 * nobody else may fill. In base64 this fits the 2 MB that the server takes in one request.
 */
export const CANVAS_YJS_SEED_MAX_BYTES = 1_500_000;

export const maxCanvasYjsUpdateBytes = (seed?: boolean) =>
  seed ? CANVAS_YJS_SEED_MAX_BYTES : CANVAS_YJS_UPDATE_MAX_BYTES;

export const AppendCanvasYjsInputSchema = CanvasYjsClientIdInputSchema.extend({
  batchId: z.string().min(1).max(128),
  seed: z.literal(true).optional(),
  update: z
    .base64()
    .min(1)
    .max(4 * Math.ceil(CANVAS_YJS_SEED_MAX_BYTES / 3)),
}).refine(
  ({ seed, update }) => {
    const unpaddedLength = update.replace(/=+$/, '').length;
    return (
      Math.floor((unpaddedLength * 3) / 4) <= maxCanvasYjsUpdateBytes(seed)
    );
  },
  { path: ['update'], message: 'This Yjs update is too large.' }
);
export type AppendCanvasYjsInput = z.infer<typeof AppendCanvasYjsInputSchema>;

const CURSOR_COLORS = [
  '#2563eb',
  '#c2410c',
  '#7c3aed',
  '#15803d',
  '#be185d',
  '#0369a1',
  '#a16207',
  '#dc2626',
  '#0f766e',
  '#9333ea',
];

export function cursorColorOf(userId: string): string {
  // FNV-1a spreads similar IDs across the palette.
  let hash = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    hash = Math.imul(hash ^ userId.charCodeAt(i), 0x01000193);
  }
  return CURSOR_COLORS[(hash >>> 0) % CURSOR_COLORS.length]!;
}

const YjsItemIdSchema = z.strictObject({
  client: z.int().min(0).max(0xffff_ffff),
  clock: z.int().nonnegative(),
});

const YjsRelativePositionSchema = z
  .strictObject({
    type: YjsItemIdSchema.nullable().default(null),
    tname: z.string().nullable().default(null),
    item: YjsItemIdSchema.nullable().default(null),
    assoc: z.int().default(0),
  })
  .refine(({ type, tname }) => (type === null) !== (tname === null));

export const CanvasAwarenessStateSchema = z
  .strictObject({
    name: z.string(),
    color: z.string(),
    focusing: z.boolean(),
    awarenessData: z.record(z.string(), z.json()),
    anchorPos: YjsRelativePositionSchema.nullable(),
    focusPos: YjsRelativePositionSchema.nullable(),
  })
  .nullable();

export const SetCanvasAwarenessInputSchema =
  CanvasYjsClientIdInputSchema.extend({
    update: z.base64().min(1).max(16_384),
  });
export type SetCanvasAwarenessInput = z.infer<
  typeof SetCanvasAwarenessInputSchema
>;

export const ClearCanvasAwarenessInputSchema = CanvasYjsClientIdInputSchema;
export type ClearCanvasAwarenessInput = z.infer<
  typeof ClearCanvasAwarenessInputSchema
>;

export const CanvasLinkCardSchema = CanvasSchema.pick({
  id: true,
  title: true,
  icon: true,
  coverPreset: true,
  roomId: true,
  roomKind: true,
  roomName: true,
  updatedAt: true,
  updatedByName: true,
}).extend({
  excerpt: z.string().max(CANVAS_LINK_EXCERPT_MAX),
});
export type CanvasLinkCard = z.infer<typeof CanvasLinkCardSchema>;

export const CanvasLinkCardResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), canvas: CanvasLinkCardSchema }),
  z.object({ status: z.literal('inaccessible') }),
  z.object({ status: z.literal('deleted') }),
]);
export type CanvasLinkCardResult = z.infer<typeof CanvasLinkCardResultSchema>;

/** `channel` keeps canvases in channels, and `shared` keeps standalone ones shared with the viewer. */
export const CanvasScopeSchema = z.enum(['all', 'channel', 'shared']);
export type CanvasScope = z.infer<typeof CanvasScopeSchema>;

export const ListCanvasesInputSchema = z.object({
  scope: CanvasScopeSchema.default('all'),
});

const CanvasTitleSchema = z.string().trim().max(CANVAS_TITLE_MAX);

/** With a `roomId`, adds a canvas to that channel. The content fields seed a new canvas, as an AI draft does. */
export const CreateCanvasInputSchema = z
  .object({
    title: CanvasTitleSchema.optional(),
    roomId: z.string().optional(),
    /** What the live document is seeded from when there is no `snapshotJson`. */
    initialMarkdown: z.string().max(CANVAS_MARKDOWN_MAX).optional(),
    snapshotJson: CanvasSnapshotSchema.optional(),
    markdown: z.string().max(CANVAS_MARKDOWN_MAX).optional(),
    /** The thread root the canvas was drafted from. */
    sourceThreadId: z.string().optional(),
    /** The messages the draft cites, which the creator must be able to read. */
    sourceMessageIds: z.array(z.string()).max(SUMMARY_MESSAGES_MAX).optional(),
    /** Records `snapshotJson` as the canvas's first version, with this trigger. */
    versionTrigger: z.literal('ai_draft').optional(),
  })
  .refine((input) => !input.versionTrigger || input.snapshotJson, {
    message: 'A first version needs the editor state.',
    path: ['snapshotJson'],
  });
export type CreateCanvasInput = z.infer<typeof CreateCanvasInputSchema>;

/** `undefined` leaves a field alone, and `null` clears `icon` and `coverPreset`. */
export const UpdateCanvasInputSchema = z.object({
  canvasId: z.string(),
  title: CanvasTitleSchema.optional(),
  icon: z.string().trim().min(1).max(CANVAS_ICON_MAX).nullable().optional(),
  coverPreset: CanvasCoverPresetSchema.nullable().optional(),
  snapshotJson: CanvasSnapshotSchema.optional(),
  markdown: z.string().max(CANVAS_MARKDOWN_MAX).optional(),
});
export type UpdateCanvasInput = z.infer<typeof UpdateCanvasInputSchema>;

export const CanvasMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role: CanvasRoleSchema,
  addedAt: z.coerce.date(),
});
export type CanvasMember = z.infer<typeof CanvasMemberSchema>;

/** Sharing with someone already on the canvas changes their role. */
export const ShareCanvasInputSchema = z.object({
  canvasId: z.string(),
  userIds: z.array(z.string()).min(1).max(CANVAS_SHARE_MAX),
  role: CanvasRoleSchema,
});
export type ShareCanvasInput = z.infer<typeof ShareCanvasInputSchema>;

export const CanvasMemberInputSchema = z.object({
  canvasId: z.string(),
  userId: z.string(),
});

export const UpdateCanvasMemberRoleInputSchema = CanvasMemberInputSchema.extend(
  { role: CanvasRoleSchema }
);

/** Editors can read the seed until a seed append persists it. */
export const CanvasBootstrapSchema = z.object({
  claimed: z.boolean(),
  /** The saved editor state, serialized. Wins over `initialMarkdown`. */
  snapshotJson: z.string().nullable(),
  initialMarkdown: z.string().nullable(),
});
export type CanvasBootstrap = z.infer<typeof CanvasBootstrapSchema>;

/** SHA-256 of `JSON.stringify(snapshotJson)` as hex. */
const CanvasContentHashSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const SaveCanvasSnapshotInputSchema = z.object({
  canvasId: z.string(),
  snapshotJson: CanvasSnapshotSchema,
  markdown: z.string().max(CANVAS_MARKDOWN_MAX),
  /** A save that matches the stored hash writes nothing. */
  contentHash: CanvasContentHashSchema,
});
export type SaveCanvasSnapshotInput = z.infer<
  typeof SaveCanvasSnapshotInputSchema
>;

export const CanvasSnapshotSavedSchema = z.object({
  saved: z.boolean(),
  updatedAt: z.coerce.date(),
});

export const CanvasCommentAuthorSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
});

export const CanvasCommentSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  author: CanvasCommentAuthorSchema,
  /** Markdown, as in a message. A mention is `<@userId>`. */
  body: z.string(),
  editedAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
});
export type CanvasComment = z.infer<typeof CanvasCommentSchema>;

/** Comments on one passage, oldest first. The passage is a mark in the document carrying the thread's id. */
export const CanvasCommentThreadSchema = z.object({
  id: z.string(),
  canvasId: z.string(),
  /** The passage as it read when the thread started, kept after it is edited or deleted. */
  quote: z.string(),
  resolvedAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
  comments: z.array(CanvasCommentSchema),
});
export type CanvasCommentThread = z.infer<typeof CanvasCommentThreadSchema>;

export const CreateCanvasCommentThreadInputSchema = z.object({
  canvasId: z.string(),
  quote: z.string().trim().min(1).max(CANVAS_QUOTE_MAX),
  body: MessageBodySchema,
});

export const ReplyCanvasCommentInputSchema = z.object({
  canvasId: z.string(),
  threadId: z.string(),
  body: MessageBodySchema,
});

export const CanvasCommentInputSchema = z.object({
  canvasId: z.string(),
  commentId: z.string(),
});

export const EditCanvasCommentInputSchema = CanvasCommentInputSchema.extend({
  body: MessageBodySchema,
});

export const ResolveCanvasCommentThreadInputSchema = z.object({
  canvasId: z.string(),
  threadId: z.string(),
  resolved: z.boolean(),
});

export const EmbeddedMessagesInputSchema = z.object({
  canvasId: z.string(),
  messageIds: z.array(z.string()).min(1).max(CANVAS_EMBEDS_MAX),
});

/** A message embedded in a canvas. Only `ok` carries any of it, so a viewer outside its room learns nothing. */
export const EmbeddedMessageSchema = z.discriminatedUnion('status', [
  z.object({
    messageId: z.string(),
    status: z.literal('ok'),
    message: MessageHitSchema,
  }),
  z.object({ messageId: z.string(), status: z.literal('inaccessible') }),
  z.object({ messageId: z.string(), status: z.literal('deleted') }),
]);
export type EmbeddedMessage = z.infer<typeof EmbeddedMessageSchema>;

/** `auto` is the autosave checkpoint, at most one per 5 minutes; `manual` is one a person saved. */
export const CanvasVersionTriggerSchema = z.enum([
  'auto',
  'manual',
  'restore',
  'ai_draft',
]);
export type CanvasVersionTrigger = z.infer<typeof CanvasVersionTriggerSchema>;

/** A version as the history list shows it, without its content. */
export const CanvasVersionSummarySchema = z.object({
  id: z.string(),
  canvasId: z.string(),
  label: z.string().nullable(),
  trigger: CanvasVersionTriggerSchema,
  /** Null for an autosave whose author left, and for an AI draft. */
  author: CanvasCommentAuthorSchema.nullable(),
  createdAt: z.coerce.date(),
});
export type CanvasVersionSummary = z.infer<typeof CanvasVersionSummarySchema>;

export const CanvasVersionSchema = CanvasVersionSummarySchema.extend({
  snapshotJson: z.record(z.string(), z.unknown()),
  markdown: z.string(),
});
export type CanvasVersion = z.infer<typeof CanvasVersionSchema>;

export const ListCanvasVersionsInputSchema = z.object({
  canvasId: z.string(),
  /** The `nextCursor` of the page before. */
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(CANVAS_VERSIONS_PAGE_MAX).default(50),
});

/** Newest first. `nextCursor` is null on the last page. */
export const CanvasVersionPageSchema = z.object({
  items: z.array(CanvasVersionSummarySchema),
  nextCursor: z.string().nullable(),
});
export type CanvasVersionPage = z.infer<typeof CanvasVersionPageSchema>;

export const CanvasVersionInputSchema = z.object({
  canvasId: z.string(),
  versionId: z.string(),
});

export const CreateCanvasVersionInputSchema = z.object({
  canvasId: z.string(),
  label: z.string().trim().max(CANVAS_VERSION_LABEL_MAX).optional(),
  snapshotJson: CanvasSnapshotSchema,
  markdown: z.string().max(CANVAS_MARKDOWN_MAX),
  /** Worked out from `snapshotJson` when left out. */
  contentHash: CanvasContentHashSchema.optional(),
});
export type CreateCanvasVersionInput = z.infer<
  typeof CreateCanvasVersionInputSchema
>;

/** `current*` is the open editor's content, kept as a safety version first when no version holds it yet. */
export const RestoreCanvasVersionInputSchema = z.object({
  canvasId: z.string(),
  versionId: z.string(),
  currentSnapshotJson: CanvasSnapshotSchema.optional(),
  currentMarkdown: z.string().max(CANVAS_MARKDOWN_MAX).optional(),
});
export type RestoreCanvasVersionInput = z.infer<
  typeof RestoreCanvasVersionInputSchema
>;

export const CanvasVersionRestoredSchema = z.object({
  canvas: CanvasDocumentSchema,
  restoredVersion: CanvasVersionSummarySchema,
  safetyVersion: CanvasVersionSummarySchema.nullable(),
});
export type CanvasVersionRestored = z.infer<typeof CanvasVersionRestoredSchema>;

export const CanvasDraftInputSchema = z.object({
  /** The thread's root message. */
  messageId: z.string(),
});

/** What the model returns for a canvas draft. A source label is a message's label in the prompt, such as "m3". */
export const ModelCanvasDraftSchema = z.object({
  title: z
    .string()
    .describe('A short title for the canvas, under 80 characters.'),
  sections: z.array(
    z.object({
      heading: z.string().describe('A short section heading.'),
      markdown: z
        .string()
        .describe(
          'The section body in Markdown: paragraphs, bullets, or code.'
        ),
      sourceLabels: z
        .array(z.string())
        .describe(
          'The labels of the messages this section draws from, such as "m3".'
        ),
    })
  ),
  actionItems: z.array(
    z.object({
      text: z.string().describe('One task someone agreed or was asked to do.'),
      sourceLabel: z
        .string()
        .describe(
          'The label of the message the task comes from, such as "m3".'
        ),
    })
  ),
});
export type ModelCanvasDraft = z.infer<typeof ModelCanvasDraftSchema>;

/** A draft as the requester sees it. Every link in `markdown` points at a message the model read. */
export const CanvasDraftSchema = z.object({
  title: z.string(),
  markdown: z.string(),
  /** The thread's root message. */
  sourceThreadId: z.string(),
  /** The cited messages in order of first citation. */
  sourceMessageIds: z.array(z.string()),
});
export type CanvasDraft = z.infer<typeof CanvasDraftSchema>;

export const CanvasDraftEventSchema = z.discriminatedUnion('type', [
  /** The draft so far, as Markdown. Only cited messages the model read are linked. */
  z.object({
    type: z.literal('partial'),
    messageCount: z.number().int(),
    title: z.string(),
    markdown: z.string(),
  }),
  /** The finished draft, last. Nothing is saved until the requester creates the canvas. */
  z.object({ type: z.literal('done'), draft: CanvasDraftSchema }),
]);
export type CanvasDraftEvent = z.infer<typeof CanvasDraftEventSchema>;
