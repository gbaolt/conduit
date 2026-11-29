import { asyncIteratorObject, oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';
import { z } from 'zod';

import { aiErrors } from '@/contracts/ai-settings';
import {
  OpenCanvasYjsResultSchema,
  AppendCanvasYjsInputSchema,
  CanvasBootstrapSchema,
  CanvasCommentInputSchema,
  CanvasCommentSchema,
  CanvasCommentThreadSchema,
  CanvasDocumentSchema,
  CanvasDraftEventSchema,
  CanvasDraftInputSchema,
  CanvasIdInputSchema,
  CanvasLinkCardResultSchema,
  CanvasLiveblocksAuthSchema,
  CanvasMemberInputSchema,
  CanvasMemberSchema,
  CanvasSchema,
  CanvasSnapshotSavedSchema,
  CanvasVersionInputSchema,
  CanvasVersionPageSchema,
  CanvasVersionRestoredSchema,
  CanvasVersionSchema,
  CanvasVersionSummarySchema,
  ClearCanvasAwarenessInputSchema,
  CreateCanvasCommentThreadInputSchema,
  CreateCanvasInputSchema,
  CreateCanvasVersionInputSchema,
  EditCanvasCommentInputSchema,
  EmbeddedMessageSchema,
  EmbeddedMessagesInputSchema,
  ListCanvasesInputSchema,
  ListCanvasVersionsInputSchema,
  ReplyCanvasCommentInputSchema,
  ResolveCanvasCommentThreadInputSchema,
  RestoreCanvasVersionInputSchema,
  SaveCanvasSnapshotInputSchema,
  SetCanvasAwarenessInputSchema,
  ShareCanvasInputSchema,
  UpdateCanvasInputSchema,
  UpdateCanvasMemberRoleInputSchema,
} from '@/schemas/canvases';
import { RoomIdInputSchema } from '@/schemas/rooms';

export const canvasErrors = {
  NOT_FOUND: { status: 404, message: 'Canvas not found.' },
  FORBIDDEN: {
    status: 403,
    message: 'You do not have permission to do that on this canvas.',
  },
  CHANNEL_ARCHIVED: {
    status: 409,
    message: 'This channel is archived, so its canvas is read-only.',
  },
  LAST_EDITOR: {
    status: 409,
    message: 'A canvas needs at least one person who can edit it.',
  },
  NOT_A_MEMBER: {
    status: 400,
    message: 'Share only with people in this workspace.',
  },
  COMMENT_NOT_FOUND: { status: 404, message: 'Comment not found.' },
  VERSION_NOT_FOUND: { status: 404, message: 'Version not found.' },
  INVALID_YJS_UPDATE: { status: 400, message: 'Invalid Yjs update.' },
  already_seeded: { status: 409, message: 'This canvas already has a seed.' },
  CANVAS_YJS_SIZE_LIMIT: {
    status: 413,
    message: 'This canvas is too large to edit.',
  },
  INVALID_CANVAS_AWARENESS: {
    status: 400,
    message: 'Invalid canvas awareness update.',
  },
  CANVAS_AWARENESS_LIMIT: {
    status: 429,
    message: 'You have too many live tabs on this canvas.',
  },
  CANVAS_IMPORT_UNAVAILABLE: {
    status: 503,
    message: 'Liveblocks is not configured for this canvas import.',
  },
  NOTHING_TO_DRAFT: {
    status: 409,
    message: 'This thread has no messages to draft from.',
  },
} as const;

const {
  NOT_FOUND,
  FORBIDDEN,
  CHANNEL_ARCHIVED,
  LAST_EDITOR,
  NOT_A_MEMBER,
  COMMENT_NOT_FOUND,
  VERSION_NOT_FOUND,
  NOTHING_TO_DRAFT,
  INVALID_YJS_UPDATE,
  already_seeded,
  CANVAS_YJS_SIZE_LIMIT,
  INVALID_CANVAS_AWARENESS,
  CANVAS_AWARENESS_LIMIT,
  CANVAS_IMPORT_UNAVAILABLE,
} = canvasErrors;
const { AI_DISABLED, AI_UNAVAILABLE } = aiErrors;

/** The room's canvases, oldest first. Each is a tab beside Messages. */
export const listRoomCanvasesContract = oc
  .meta(openapi({ method: 'GET', path: '/rooms/{roomId}/canvases' }))
  .errors({ NOT_FOUND })
  .input(RoomIdInputSchema)
  .output(z.array(CanvasSchema));

/** Every canvas the viewer can read, recently updated first. */
export const listCanvasesContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases' }))
  .input(ListCanvasesInputSchema)
  .output(z.array(CanvasSchema));

export const getCanvasContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}' }))
  .errors({ NOT_FOUND })
  .input(CanvasIdInputSchema)
  .output(CanvasDocumentSchema);

export const createCanvasContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(CreateCanvasInputSchema)
  .output(CanvasDocumentSchema);

export const updateCanvasContract = oc
  .meta(openapi({ method: 'PATCH', path: '/canvases/{canvasId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(UpdateCanvasInputSchema)
  .output(CanvasSchema);

export const deleteCanvasContract = oc
  .meta(openapi({ method: 'DELETE', path: '/canvases/{canvasId}' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(CanvasIdInputSchema)
  .output(z.void());

/** The people a standalone canvas is shared with. Empty for a channel canvas, which its channel's people read. */
export const listCanvasMembersContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}/members' }))
  .errors({ NOT_FOUND })
  .input(CanvasIdInputSchema)
  .output(z.array(CanvasMemberSchema));

export const shareCanvasContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases/{canvasId}/members' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, LAST_EDITOR, NOT_A_MEMBER })
  .input(ShareCanvasInputSchema)
  .output(z.void());

export const updateCanvasMemberRoleContract = oc
  .meta(
    openapi({ method: 'PATCH', path: '/canvases/{canvasId}/members/{userId}' })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, LAST_EDITOR })
  .input(UpdateCanvasMemberRoleInputSchema)
  .output(z.void());

/** Anyone may remove themselves. Removing someone else takes `manageSharing`. */
export const removeCanvasMemberContract = oc
  .meta(
    openapi({ method: 'DELETE', path: '/canvases/{canvasId}/members/{userId}' })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, LAST_EDITOR })
  .input(CanvasMemberInputSchema)
  .output(z.void());

/** Read access to the canvas's live room for anyone who can view it, and write access for editors. */
export const canvasLiveblocksAuthContract = oc
  .meta(
    openapi({ method: 'POST', path: '/canvases/{canvasId}/liveblocks-auth' })
  )
  .errors({ NOT_FOUND })
  .input(CanvasIdInputSchema)
  .output(CanvasLiveblocksAuthSchema);

export const openCanvasYjsContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}/yjs' }))
  .errors({ NOT_FOUND, CANVAS_YJS_SIZE_LIMIT, CANVAS_IMPORT_UNAVAILABLE })
  .input(CanvasIdInputSchema)
  .output(OpenCanvasYjsResultSchema);

export const appendCanvasYjsContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases/{canvasId}/yjs' }))
  .errors({
    NOT_FOUND,
    FORBIDDEN,
    CHANNEL_ARCHIVED,
    INVALID_YJS_UPDATE,
    already_seeded,
    CANVAS_YJS_SIZE_LIMIT,
  })
  .input(AppendCanvasYjsInputSchema)
  .output(z.void());

export const setCanvasAwarenessContract = oc
  .meta(openapi({ method: 'PUT', path: '/canvases/{canvasId}/awareness' }))
  .errors({
    NOT_FOUND,
    FORBIDDEN,
    INVALID_CANVAS_AWARENESS,
    CANVAS_AWARENESS_LIMIT,
  })
  .input(SetCanvasAwarenessInputSchema)
  .output(z.void());

export const clearCanvasAwarenessContract = oc
  .meta(
    openapi({
      method: 'DELETE',
      path: '/canvases/{canvasId}/awareness/{clientId}',
    })
  )
  .errors({ NOT_FOUND })
  .input(ClearCanvasAwarenessInputSchema)
  .output(z.void());

/** Claims the one-time seeding of the canvas's empty live document. Viewers never claim it. */
export const claimCanvasBootstrapContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases/{canvasId}/bootstrap' }))
  .errors({ NOT_FOUND })
  .input(CanvasIdInputSchema)
  .output(CanvasBootstrapSchema);

/** Mirrors the live document into Postgres. */
export const saveCanvasSnapshotContract = oc
  .meta(openapi({ method: 'PUT', path: '/canvases/{canvasId}/snapshot' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(SaveCanvasSnapshotInputSchema)
  .output(CanvasSnapshotSavedSchema);

/** Every thread with at least one comment, oldest first. Anyone who can view the canvas reads them. */
export const listCanvasCommentsContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}/threads' }))
  .errors({ NOT_FOUND })
  .input(CanvasIdInputSchema)
  .output(z.array(CanvasCommentThreadSchema));

export const createCanvasCommentThreadContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases/{canvasId}/threads' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(CreateCanvasCommentThreadInputSchema)
  .output(CanvasCommentThreadSchema);

export const replyCanvasCommentContract = oc
  .meta(
    openapi({
      method: 'POST',
      path: '/canvases/{canvasId}/threads/{threadId}/comments',
    })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, COMMENT_NOT_FOUND })
  .input(ReplyCanvasCommentInputSchema)
  .output(CanvasCommentSchema);

/** Only a comment's author may edit it. */
export const editCanvasCommentContract = oc
  .meta(
    openapi({
      method: 'PATCH',
      path: '/canvases/{canvasId}/comments/{commentId}',
    })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, COMMENT_NOT_FOUND })
  .input(EditCanvasCommentInputSchema)
  .output(CanvasCommentSchema);

/** Only a comment's author may delete it. A thread left with no comments leaves the list. */
export const deleteCanvasCommentContract = oc
  .meta(
    openapi({
      method: 'DELETE',
      path: '/canvases/{canvasId}/comments/{commentId}',
    })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, COMMENT_NOT_FOUND })
  .input(CanvasCommentInputSchema)
  .output(z.void());

export const resolveCanvasCommentThreadContract = oc
  .meta(
    openapi({
      method: 'PATCH',
      path: '/canvases/{canvasId}/threads/{threadId}',
    })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, COMMENT_NOT_FOUND })
  .input(ResolveCanvasCommentThreadInputSchema)
  .output(CanvasCommentThreadSchema);

/** The messages a canvas embeds, in the order asked, each checked against the rooms the viewer can read. */
export const canvasEmbeddedMessagesContract = oc
  .meta(
    openapi({ method: 'POST', path: '/canvases/{canvasId}/embedded-messages' })
  )
  .errors({ NOT_FOUND })
  .input(EmbeddedMessagesInputSchema)
  .output(z.array(EmbeddedMessageSchema));

/** A canvas shared as a link, checked against the viewer's own access. */
export const canvasLinkCardContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}/link-card' }))
  .input(CanvasIdInputSchema)
  .output(CanvasLinkCardResultSchema);

/** The canvas's versions, newest first. Anyone who can view the canvas reads them. */
export const listCanvasVersionsContract = oc
  .meta(openapi({ method: 'GET', path: '/canvases/{canvasId}/versions' }))
  .errors({ NOT_FOUND, VERSION_NOT_FOUND })
  .input(ListCanvasVersionsInputSchema)
  .output(CanvasVersionPageSchema);

export const getCanvasVersionContract = oc
  .meta(
    openapi({
      method: 'GET',
      path: '/canvases/{canvasId}/versions/{versionId}',
    })
  )
  .errors({ NOT_FOUND, VERSION_NOT_FOUND })
  .input(CanvasVersionInputSchema)
  .output(CanvasVersionSchema);

/** Saves the content as a named version, whenever the last one was. */
export const createCanvasVersionContract = oc
  .meta(openapi({ method: 'POST', path: '/canvases/{canvasId}/versions' }))
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED })
  .input(CreateCanvasVersionInputSchema)
  .output(CanvasVersionSummarySchema);

/** Makes the version the canvas's content, keeping what it replaces as a version first. */
export const restoreCanvasVersionContract = oc
  .meta(
    openapi({
      method: 'POST',
      path: '/canvases/{canvasId}/versions/{versionId}/restore',
    })
  )
  .errors({ NOT_FOUND, FORBIDDEN, CHANNEL_ARCHIVED, VERSION_NOT_FOUND })
  .input(RestoreCanvasVersionInputSchema)
  .output(CanvasVersionRestoredSchema);

/** Streams a canvas draft of a thread. Only the requester sees it, and nothing is saved until `create`. */
export const draftCanvasFromThreadContract = oc
  .meta(openapi({ method: 'POST', path: '/messages/{messageId}/canvas-draft' }))
  .errors({ NOT_FOUND, NOTHING_TO_DRAFT, AI_DISABLED, AI_UNAVAILABLE })
  .input(CanvasDraftInputSchema)
  .output(asyncIteratorObject(CanvasDraftEventSchema));
