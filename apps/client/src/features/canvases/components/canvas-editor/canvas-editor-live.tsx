'use client';

import { type CanvasDocument, cursorColorOf } from '@conduit/contract';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@conduit/ui/components/alert';
import { toast } from '@conduit/ui/components/toast';
import { CollaborationPlugin } from '@lexical/react/LexicalCollaborationPlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { IconPlugConnectedX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  $createParagraphNode,
  $getRoot,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
} from 'lexical';
import {
  type ComponentProps,
  type RefObject,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Doc, XmlText } from 'yjs';

import { sessionQuery } from '@/services/auth/queries';
import {
  canvasYjsApi,
  useClaimCanvasBootstrap,
} from '@/services/canvases/hooks';
import { openRawLiveStream } from '@/services/messages/live';

import { $seedCanvasFromMarkdown } from '../../lib/canvas-extension';
import {
  createNeonYjsProvider,
  type NeonYjsProvider,
  type NeonYjsStatus,
  type ReadCanvasYjsCheckpoint,
} from '../../lib/neon-yjs-provider';
import { CanvasLiveOpenError } from '../canvas-collab-provider';
import { CanvasPresenceAvatars } from '../canvas-presence-avatars';
import {
  CanvasEditorSnapshot,
  type CanvasSaveStatus,
} from './canvas-editor-snapshot';

/**
 * `loading` until the live document first syncs, then `offline` whenever the connection drops.
 * `failed` when the server refuses the live document before it loads.
 */
export type CanvasLiveState = 'loading' | 'ready' | 'offline' | 'failed';

type ProviderFactory = ComponentProps<
  typeof CollaborationPlugin
>['providerFactory'];

function seedCanvas(
  editor: LexicalEditor,
  seed: { snapshotJson: string | null; initialMarkdown: string | null },
  names: ReadonlyMap<string, string>
) {
  if (seed.snapshotJson) {
    editor.setEditorState(editor.parseEditorState(seed.snapshotJson), {
      tag: HISTORY_MERGE_TAG,
    });
    return;
  }
  editor.update(
    () => {
      if (!$getRoot().isEmpty()) return;
      if (seed.initialMarkdown) {
        $seedCanvasFromMarkdown(seed.initialMarkdown, names);
      } else {
        $getRoot().append($createParagraphNode());
      }
    },
    { discrete: true, tag: HISTORY_MERGE_TAG }
  );
}

/**
 * Binds the editor to the canvas's live Yjs document: other people's edits and cursors, per-person undo,
 * the one-time seed of an empty document, a banner while the connection is down, and avatars in the header.
 */
export function CanvasEditorLive({
  canvas,
  checkpoint,
  names,
  cursorsRef,
  presenceSlot,
  onReopen,
  onEditorError,
  onStateChange,
  onStatusChange,
}: {
  canvas: CanvasDocument;
  checkpoint: ReadCanvasYjsCheckpoint | undefined;
  names: ReadonlyMap<string, string>;
  cursorsRef: RefObject<HTMLDivElement | null>;
  presenceSlot: HTMLElement | null;
  onReopen: () => void;
  /** Reopens the canvas after the editor failed. False when it failed again too soon to try once more. */
  onEditorError: () => boolean;
  onStateChange: (state: CanvasLiveState) => void;
  onStatusChange: (status: CanvasSaveStatus) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const { data: session } = useQuery(sessionQuery);
  const claim = useClaimCanvasBootstrap();
  const canEdit = canvas.access.edit;
  const [provider, setProvider] = useState<NeonYjsProvider | null>(null);
  const [synced, setSynced] = useState(false);
  const [seeded, setSeeded] = useState(!canEdit);
  const [status, setStatus] = useState<NeonYjsStatus>('connecting');
  const [deniedReason, setDeniedReason] = useState<string | null>(null);
  const claiming = useRef(false);
  const abandonedRef = useRef(false);

  const providerFactory = useMemo<ProviderFactory>(
    () => (id, docMap) => {
      const doc = new Doc();
      docMap.set(id, doc);
      const next = createNeonYjsProvider({
        canvasId: canvas.id,
        doc,
        canWrite: canEdit,
        checkpoint,
        api: canvasYjsApi,
        openStream: openRawLiveStream,
        onSeedRejected: () => {
          abandonedRef.current = true;
          onReopen();
        },
        onDenied: (reason) => {
          setDeniedReason(reason);
          // A refused seed still shows what the canvas holds.
          setSeeded(true);
        },
        onDiverged: onReopen,
        onEditorError: (error) => {
          abandonedRef.current = true;
          reportError(error);
          if (!onEditorError()) {
            setDeniedReason('Something went wrong. Reload the page to go on.');
          }
        },
      });
      // Registered before Lexical connects, so the first sync is never missed.
      next.on('sync', (isSynced) => {
        if (isSynced) setSynced(true);
      });
      next.on('status', (event) => setStatus(event.status as NeonYjsStatus));
      setProvider(next);
      return next;
    },
    [canvas.id, canEdit, checkpoint, onReopen, onEditorError]
  );

  // Whoever finds the live document empty asks to seed it; Postgres keeps the first seed that lands.
  const seed = useEffectEvent(() => {
    if (claiming.current || !provider) return;
    claiming.current = true;
    const root = provider.doc.get('root', XmlText);
    if (root.length > 0) {
      setSeeded(true);
      return;
    }
    claim
      .mutateAsync({ canvasId: canvas.id })
      .then((result) => {
        // Another client's seed can arrive over the stream while the claim is in flight.
        if (!result.claimed || root.length > 0) {
          setSeeded(true);
          return;
        }
        provider.seed(
          () => seedCanvas(editor, result, names),
          () => setSeeded(true)
        );
      })
      .catch((error: Error) => {
        toast.error(error.message);
        setSeeded(true);
      });
  });

  useEffect(() => {
    if (synced && !seeded) seed();
  }, [synced, seeded]);

  const loaded = synced && seeded;
  const offline = deniedReason !== null || status === 'disconnected';
  let state: CanvasLiveState = 'loading';
  if (loaded) state = offline ? 'offline' : 'ready';
  else if (deniedReason !== null) state = 'failed';
  useEffect(() => onStateChange(state), [state, onStateChange]);

  return (
    <>
      <CollaborationPlugin
        id={canvas.id}
        providerFactory={providerFactory}
        shouldBootstrap={false}
        username={session?.user.name}
        cursorColor={session ? cursorColorOf(session.user.id) : undefined}
        cursorsContainerRef={cursorsRef}
        syncCursorPositionsFn={provider?.syncCursors}
      />
      {canEdit && loaded && (
        <CanvasEditorSnapshot
          canvasId={canvas.id}
          following={deniedReason === null && status === 'connected'}
          abandonedRef={abandonedRef}
          onStatusChange={onStatusChange}
        />
      )}
      {deniedReason !== null && !loaded && (
        <CanvasLiveOpenError reason={deniedReason} onRetry={onReopen} />
      )}
      {deniedReason !== null && loaded && (
        <Alert role="alert" className="animate-canvas-pop-in mb-4 ml-8 w-auto">
          <IconPlugConnectedX />
          <AlertTitle>Live editing paused</AlertTitle>
          <AlertDescription>{deniedReason}</AlertDescription>
        </Alert>
      )}
      {deniedReason === null && offline && (
        <Alert role="status" className="animate-canvas-pop-in mb-4 ml-8 w-auto">
          <IconPlugConnectedX />
          <AlertTitle>Reconnecting to live collaboration…</AlertTitle>
          <AlertDescription>
            {canEdit
              ? 'Editing pauses until you’re back, so nothing you type is lost.'
              : 'New edits will show up once you’re back.'}
          </AlertDescription>
        </Alert>
      )}
      {presenceSlot &&
        provider &&
        createPortal(
          <CanvasPresenceAvatars provider={provider} />,
          presenceSlot
        )}
    </>
  );
}
