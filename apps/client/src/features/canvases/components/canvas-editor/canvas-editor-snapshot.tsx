'use client';

import { toast } from '@conduit/ui/components/toast';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import { COLLABORATION_TAG, HISTORY_MERGE_TAG } from 'lexical';
import { type RefObject, useEffect, useEffectEvent, useRef } from 'react';

import { useSaveCanvasSnapshot } from '@/services/canvases/hooks';

import { canvasMarkdownOf } from '../../lib/canvas-extension';

export type CanvasSaveStatus = 'saved' | 'saving' | 'failed';

/** A live canvas is already safe in its Yjs update log, so the snapshot only needs a copy once typing settles. */
const SNAPSHOT_DELAY_MS = 30_000;
/** Browsers drop a `keepalive` request whose body passes 64 KB. */
const KEEPALIVE_MAX = 60_000;

async function sha256(text: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    (byte + 0x100).toString(16).slice(1)
  ).join('');
}

/**
 * Copies a live canvas into Postgres 30 seconds after the viewer's own last edit, when the tab is hidden or
 * closed, and when the canvas closes. A copy that matches the last one is never sent. The server keeps whatever
 * copy comes last, so an editor that may lack other people's edits sends none until it has caught up.
 */
export function CanvasEditorSnapshot({
  canvasId,
  following,
  abandonedRef,
  onStatusChange,
}: {
  canvasId: string;
  /** Whether the editor has everyone's edits and the server takes its own. */
  following: boolean;
  /**
   * True once the editor failed or its seed was rejected, so it never follows again. A ref, because a reopen
   * unmounts the editor without rendering it again.
   */
  abandonedRef: RefObject<boolean>;
  onStatusChange: (status: CanvasSaveStatus) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const saveSnapshot = useSaveCanvasSnapshot();
  const dirty = useRef(false);
  const lastHash = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const save = useEffectEvent(() => {
    clearTimeout(timer.current);
    if (!dirty.current || !following || abandonedRef.current) return;
    dirty.current = false;
    const snapshotJson = editor.getEditorState().toJSON() as unknown as Record<
      string,
      unknown
    >;
    const serialized = JSON.stringify(snapshotJson);
    const markdown = canvasMarkdownOf(editor);
    const keepalive = serialized.length + markdown.length < KEEPALIVE_MAX;
    // One save at a time, so an older snapshot never lands after a newer one.
    saving.current = saving.current.then(async () => {
      const contentHash = await sha256(serialized);
      if (contentHash === lastHash.current) return;
      onStatusChange('saving');
      try {
        await saveSnapshot.mutateAsync({
          canvasId,
          snapshotJson,
          markdown,
          contentHash,
          keepalive,
        });
        lastHash.current = contentHash;
        if (!dirty.current) onStatusChange('saved');
      } catch (error) {
        dirty.current = true;
        onStatusChange('failed');
        toast.error((error as Error).message);
      }
    });
  });

  const saveLater = useEffectEvent(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(), SNAPSHOT_DELAY_MS);
  });

  useEffect(() => {
    if (following && dirty.current) saveLater();
  }, [following]);

  useEffect(() => {
    const flush = () => save();
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return mergeRegister(
      editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
        // Someone else's edit is theirs to save, and the seed is already in Postgres.
        if (tags.has(COLLABORATION_TAG) || tags.has(HISTORY_MERGE_TAG)) return;
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
        dirty.current = true;
        saveLater();
      }),
      () => {
        window.removeEventListener('pagehide', flush);
        document.removeEventListener('visibilitychange', flushWhenHidden);
        flush();
      }
    );
  }, [editor]);

  return null;
}
