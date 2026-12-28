import {
  CANVAS_EMBEDS_MAX,
  type CanvasScope,
  type EmbeddedMessage,
  type Issue,
} from '@conduit/contract';
import { queryOptions } from '@tanstack/react-query';

import { client, orpc } from '@/lib/orpc';

/** The channel's canvases, oldest first. Each is a tab beside Messages. */
export const roomCanvasesQuery = (roomId: string) =>
  orpc.canvases.listRoomCanvases.queryOptions({ input: { roomId } });

export const canvasesQuery = (scope: CanvasScope) =>
  orpc.canvases.list.queryOptions({ input: { scope } });

/** A canvas the viewer cannot read answers NOT_FOUND, which retrying never changes. */
export const canvasQuery = (canvasId: string) =>
  orpc.canvases.get.queryOptions({ input: { canvasId }, retry: false });

/** Resolve each viewer's current access, including canvases without a channel live stream. */
export const canvasIssueQuery = (
  issueId: string,
  { poll = true, enabled = true }: { poll?: boolean; enabled?: boolean } = {}
) =>
  queryOptions({
    queryKey: [...orpc.issues.key(), 'canvas-embed', issueId] as const,
    queryFn: async ({ signal }): Promise<Issue | null> => {
      try {
        return await client.issues.get({ id: issueId }, { signal });
      } catch (error) {
        if (signal.aborted) throw error;
        return null;
      }
    },
    enabled,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: poll ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

export const canvasMembersQuery = (canvasId: string) =>
  orpc.canvases.listMembers.queryOptions({ input: { canvasId } });

/**
 * Read once per canvas opening, alongside the canvas, so the live document starts from it without
 * another request.
 */
export const canvasYjsOpeningQuery = (canvasId: string, openingId?: string) => {
  const baseKey = orpc.canvases.openYjs.key({ input: { canvasId } });
  return queryOptions({
    queryKey: openingId ? ([...baseKey, openingId] as const) : baseKey,
    queryFn: async ({ signal }) => {
      // Taken before the request, so a slow response never makes the checkpoint look fresher than it is.
      const readAt = Date.now();
      const state = await client.canvases.openYjs({ canvasId }, { signal });
      return { state, readAt };
    },
    // The page passes the result down unread. Components read its fields one by one, and React Query tells nobody
    // about a field that arrives before it is read, so the canvas would stay read-only.
    notifyOnChangeProps: 'all',
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
};

export const canvasCommentsQuery = (canvasId: string) =>
  orpc.canvases.listComments.queryOptions({ input: { canvasId } });

/** The canvas's versions, newest first, a page at a time. */
export const canvasVersionsQuery = (canvasId: string) =>
  orpc.canvases.listVersions.infiniteOptions({
    input: (cursor: string | undefined) => ({ canvasId, cursor }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** A saved version never changes, so it is read once. */
export const canvasVersionQuery = (canvasId: string, versionId: string) =>
  orpc.canvases.getVersion.queryOptions({
    input: { canvasId, versionId },
    staleTime: Infinity,
  });

type EmbedBatch = {
  canvasId: string;
  ids: Set<string>;
  result: Promise<Map<string, EmbeddedMessage>>;
};
let embedBatch: EmbedBatch | null = null;

// Every embed asking in the same tick shares one request.
function loadEmbeddedMessage(canvasId: string, messageId: string) {
  if (
    !embedBatch ||
    embedBatch.canvasId !== canvasId ||
    embedBatch.ids.size >= CANVAS_EMBEDS_MAX
  ) {
    const ids = new Set<string>();
    const result = Promise.resolve().then(async () => {
      if (embedBatch?.ids === ids) embedBatch = null;
      const list = await client.canvases.embeddedMessages({
        canvasId,
        messageIds: [...ids],
      });
      return new Map(list.map((each) => [each.messageId, each]));
    });
    embedBatch = { canvasId, ids, result };
  }
  embedBatch.ids.add(messageId);
  return embedBatch.result.then((found) => found.get(messageId)!);
}

/** One message a canvas embeds, as the viewer may see it. */
export const canvasEmbeddedMessageQuery = (
  canvasId: string,
  messageId: string
) =>
  queryOptions({
    queryKey: [
      ...orpc.canvases.embeddedMessages.key({ input: { canvasId } }),
      messageId,
    ],
    queryFn: () => loadEmbeddedMessage(canvasId, messageId),
  });
