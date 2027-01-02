'use client';

import { type CanvasDocument, cursorColorOf } from '@conduit/contract';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@conduit/ui/components/alert';
import { CollaborationPlugin } from '@lexical/react/LexicalCollaborationPlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { IconPlugConnectedX } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
import { canvasQuery } from '@/services/canvases/queries';
import { openRawLiveStream } from '@/services/messages/live';

import { $seedCanvasFromMarkdown } from '../../lib/canvas-extension';
import {
  createNeonYjsProvider,
  type NeonYjsProvider,
  type NeonYjsStatus,
  type ReadCanvasYjsCheckpoint,
  refusalOf,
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

/**
 * The first copy of an empty live document. It is `written` in this editor before the server has it, and
 * `awaited` when only someone else can write it.
 */
type CanvasSeedState = 'missing' | 'awaited' | 'written' | 'stored';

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

/** Says why nobody can type. */
function CanvasEditorLiveBanner({
  deniedReason,
  canEdit,
}: {
  deniedReason: string | null;
  canEdit: boolean;
}) {
  const waiting = canEdit
    ? 'Editing pauses until you’re back, so nothing you type is lost.'
    : 'New edits will show up once you’re back.';
  return (
    <Alert
      role={deniedReason === null ? 'status' : 'alert'}
      className="animate-canvas-pop-in mb-4 ml-8 w-auto"
    >
      <IconPlugConnectedX />
      <AlertTitle>
        {deniedReason === null
          ? 'Reconnecting to live collaboration…'
          : 'Live editing paused'}
      </AlertTitle>
      <AlertDescription>{deniedReason ?? waiting}</AlertDescription>
    </Alert>
  );
}

function useClaimUncolored(
  provider: NeonYjsProvider | null,
  active: boolean,
  onChange?: (claim: boolean) => void
) {
  useEffect(() => {
    if (!onChange) return;
    if (!active || !provider) {
      onChange(false);
      return;
    }
    const update = () => {
      onChange(
        provider
          .getPeers()
          .every((p) => !p.canWrite || provider.doc.clientID < p.clientId)
      );
    };
    update();
    return provider.subscribePeers(update);
  }, [active, onChange, provider]);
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
  onClaimUncoloredChange,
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
  onClaimUncoloredChange?: (claim: boolean) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const { data: session } = useQuery(sessionQuery);
  const queryClient = useQueryClient();
  const claim = useClaimCanvasBootstrap();
  const canEdit = canvas.access.edit;
  const [provider, setProvider] = useState<NeonYjsProvider | null>(null);
  const [synced, setSynced] = useState(false);
  // Without a saved copy to show meanwhile, an empty document opens as it is.
  const unseeded =
    canvas.snapshotJson || canvas.markdown ? 'awaited' : 'stored';
  const [seedState, setSeedState] = useState<CanvasSeedState>(
    canEdit ? 'missing' : unseeded
  );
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
        onDenied: setDeniedReason,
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

  // A refused claim can mean that edit access changed. If the viewer may edit after all, posting opened again
  // in the meantime, so the claim gets one more try. If not, the cached access reopens the canvas to read.
  const claimSeed = async (root: XmlText) => {
    const first = await claim.mutateAsync({ canvasId: canvas.id });
    if (first.claimed || root.length > 0) return first;
    const latest = await queryClient
      .fetchQuery({ ...canvasQuery(canvas.id), staleTime: 0 })
      .catch(() => null);
    if (!latest?.access.edit || root.length > 0) return first;
    return claim.mutateAsync({ canvasId: canvas.id });
  };

  // Whoever finds the live document empty asks to seed it; Postgres keeps the first seed that lands.
  const seed = useEffectEvent(() => {
    if (claiming.current || !provider) return;
    claiming.current = true;
    const root = provider.doc.get('root', XmlText);
    if (root.length > 0) {
      setSeedState('stored');
      return;
    }
    claimSeed(root)
      .then((result) => {
        // Another client's seed can arrive over the stream while the claim is in flight.
        if (!result.claimed || root.length > 0) {
          setSeedState(root.length > 0 ? 'stored' : unseeded);
          return;
        }
        setSeedState('written');
        provider.seed(
          () => seedCanvas(editor, result, names),
          () => setSeedState('stored')
        );
      })
      .catch((error: unknown) => {
        setDeniedReason(
          refusalOf(error) ?? 'Check your connection, then try again.'
        );
      });
  });

  useEffect(() => {
    if (synced && seedState === 'missing') seed();
  }, [synced, seedState]);

  // The saved copy stays up until the live document has content.
  useEffect(() => {
    if (!synced || seedState !== 'awaited' || !provider) return;
    const root = provider.doc.get('root', XmlText);
    const check = () => {
      if (root.length > 0) setSeedState('stored');
    };
    check();
    root.observe(check);
    return () => root.unobserve(check);
  }, [synced, seedState, provider]);

  const offline = deniedReason !== null || status === 'disconnected';
  // What someone types on a first copy that loses to another one is lost, so it opens only once the server has it.
  // While that fails, it shows what the canvas holds.
  const loaded =
    synced && (seedState === 'stored' || (seedState === 'written' && offline));
  let state: CanvasLiveState = 'loading';
  if (loaded) state = offline ? 'offline' : 'ready';
  else if (deniedReason !== null) state = 'failed';
  useEffect(() => onStateChange(state), [state, onStateChange]);
  useClaimUncolored(
    provider,
    canEdit && loaded && !offline,
    onClaimUncoloredChange
  );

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
      {canEdit && loaded && seedState === 'stored' && (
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
      {offline && (deniedReason === null || loaded) && (
        <CanvasEditorLiveBanner deniedReason={deniedReason} canEdit={canEdit} />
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
