import { buildEditorFromExtensions } from '@lexical/extension';
import { INSERT_UNORDERED_LIST_COMMAND } from '@lexical/list';
import {
  createBinding,
  createUndoManager,
  initLocalState,
  setLocalStateFocus,
  syncCursorPositions,
  syncLexicalUpdateToYjs,
  syncYjsChangesToLexical,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKeyOrThrow,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  type LexicalEditor,
  type RangeSelection,
  SKIP_COLLAB_TAG,
} from 'lexical';
import { afterEach, expect } from 'vitest';
import { Doc, mergeUpdates, UndoManager } from 'yjs';

import type { RawLiveUpdate } from '@/services/messages/live';

import { createCanvasExtension } from '../canvas-extension';
import { createNeonYjsProvider } from '../neon-yjs-provider';

type RawLiveRow = Extract<RawLiveUpdate, { type: 'rows' }>['rows'][number];
type Listener = { user: string; push: (update: RawLiveUpdate) => void };

/**
 * The editors share jsdom's one selection, and it falls to offset 0 when jsdom rewrites the text it is in.
 * Lexical would take that for a click, so a remote edit would move a caret that nobody moved.
 */
const dropSelection = () => document.getSelection()?.removeAllRanges();

async function tick() {
  dropSelection();
  await new Promise((resolve) => setImmediate(resolve));
  dropSelection();
}
export async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}

/** Stores rows and sends them to everyone, like the real server. `hold` keeps them back until `deliver`. */
export function createServer() {
  const listeners = {
    canvasYjs: [] as Listener[],
    canvasAwareness: [] as Listener[],
  };
  let rowId = 0;
  let held: Map<string, (() => void)[]> | null = null;
  const sent: string[] = [];
  const stored: RawLiveRow[] = [];
  let folded: Uint8Array | null = null;
  let checkpointsReady = Promise.resolve();
  const append = async (
    kind: keyof typeof listeners,
    from: string,
    input: { clientId: string; update: string }
  ) => {
    if (kind === 'canvasYjs') sent.push(from);
    const id = String(++rowId);
    const row = {
      id,
      clientId: input.clientId,
      userId: from,
      canWrite: true,
      update: new Uint8Array(Buffer.from(input.update, 'base64')),
    };
    if (kind === 'canvasYjs') stored.push({ rowId: id, row });
    await tick();
    for (const { user, push } of listeners[kind]) {
      const send = () =>
        push({
          type: 'changes',
          changes: [{ type: 'upsert', rowId: id, row }],
          batch: { txids: [id] },
        });
      if (!held) send();
      else held.set(user, [...(held.get(user) ?? []), send]);
    }
  };
  return {
    listeners,
    append,
    sent,
    stored,
    hold: () => {
      held = new Map();
    },
    deliver: (user: string) => {
      const waiting = held?.get(user) ?? [];
      held?.set(user, []);
      for (const send of waiting) send();
    },
    release: () => {
      const waiting = [...(held?.values() ?? [])].flat();
      held = null;
      for (const send of waiting) send();
    },
    /** Folds the oldest rows into the checkpoint and drops them from the log. */
    prune: (count: number) => {
      const updates = stored
        .splice(0, count)
        .map(({ row }) => row.update as Uint8Array);
      folded = mergeUpdates(folded ? [folded, ...updates] : updates);
    },
    openYjs: async () => {
      const yjsState = folded && Buffer.from(folded).toString('base64');
      await checkpointsReady;
      return { yjsState, yjsWatermark: '0' };
    },
    /** Keeps the checkpoints back until the function it returns is called. */
    holdCheckpoints: () => {
      let answer = () => {};
      checkpointsReady = new Promise((resolve) => {
        answer = resolve;
      });
      return answer;
    },
    /** Sends `user` what is left of the log, as a stream that reconnects does. */
    reconnect: (user: string) => {
      held?.delete(user);
      const rows = [...stored];
      for (const listener of listeners.canvasYjs) {
        if (listener.user === user) listener.push({ type: 'rows', rows });
      }
    },
  };
}

const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

/** One person's editor, on the real provider and wired like `CollaborationPlugin`. */
export function openCanvas(
  server: ReturnType<typeof createServer>,
  name: string,
  clientId: number,
  {
    canWrite = true,
    onDiverged = () => {},
    setUp = () => {},
  }: {
    canWrite?: boolean;
    onDiverged?: () => void;
    /** Adds what a plugin of the canvas page adds. */
    setUp?: (editor: LexicalEditor) => void;
  } = {}
) {
  const element = document.createElement('div');
  const cursors = document.createElement('div');
  document.body.append(element, cursors);
  const editor = buildEditorFromExtensions(
    createCanvasExtension({ snapshotJson: null, markdown: '' }, new Map(), {
      collaborative: true,
    })
  );
  editor.setRootElement(element);
  setUp(editor);
  const doc = new Doc();
  doc.clientID = clientId;
  const errors: unknown[] = [];
  const provider = createNeonYjsProvider({
    canvasId: 'c1',
    doc,
    canWrite,
    api: {
      openYjs: server.openYjs,
      appendYjs: (input) => server.append('canvasYjs', name, input),
      setAwareness: (input) => server.append('canvasAwareness', name, input),
      clearAwareness: async () => undefined,
    },
    openStream: ({ stream, onStatus, onUpdate }) => {
      onStatus('live');
      const listener = { user: name, push: onUpdate };
      server.listeners[stream.kind as keyof typeof server.listeners].push(
        listener
      );
      const rows = stream.kind === 'canvasYjs' ? [...server.stored] : [];
      onUpdate({ type: 'rows', rows });
      return () => {
        const listeners =
          server.listeners[stream.kind as keyof typeof server.listeners];
        listeners.splice(listeners.indexOf(listener), 1);
      };
    },
    onSeedRejected: () => undefined,
    onDenied: (reason) => errors.push(reason),
    onEditorError: (error) => errors.push(error),
    onDiverged,
  });
  const binding = createBinding(
    editor,
    provider,
    'main',
    doc,
    new Map([['main', doc]])
  );
  binding.cursorsContainer = cursors;
  const root = binding.root.getSharedType();
  root.observeDeep((events, { origin }) => {
    if (origin === binding) return;
    const isUndo = origin instanceof UndoManager;
    syncYjsChangesToLexical(
      binding,
      provider,
      events,
      isUndo,
      provider.syncCursors
    );
  });
  editor.registerUpdateListener((update) => {
    if (update.tags.has(SKIP_COLLAB_TAG)) return;
    syncLexicalUpdateToYjs(
      binding,
      provider,
      update.prevEditorState,
      update.editorState,
      update.dirtyElements,
      update.dirtyLeaves,
      update.normalizedNodes,
      update.tags
    );
  });
  const drawCursors = () => syncCursorPositions(binding, provider);
  provider.awareness.on('update', drawCursors);
  const undoManager = createUndoManager(binding, root);
  initLocalState(provider, name, '#000', true, {});
  provider.connect();
  setLocalStateFocus(provider, name, '#000', true, {});
  const close = () => {
    provider.awareness.off('update', drawCursors);
    provider.disconnect();
    editor.setRootElement(null);
    element.remove();
    cursors.remove();
  };
  open.push(close);

  const edit = async (change: (selection: RangeSelection) => void) => {
    editor.update(
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error('no caret');
        change(selection);
      },
      { discrete: true }
    );
    await tick();
    await tick();
  };
  return {
    leave: () => {
      open.splice(open.indexOf(close), 1);
      close();
    },
    /** Makes the editor's copy of a text node differ from the document's, as a library bug would. */
    loseStep: () => {
      for (const node of binding.collabNodeMap.values()) {
        if ('_text' in node) node._text += '?';
      }
    },
    /** Makes drawing the other people's cursors throw, as a library bug would. */
    breakCursors: () => {
      provider.awareness.getStates().set(1, null as never);
    },
    errors,
    binding,
    undoManager,
    /** One entry for each row. */
    rows: () =>
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map((row) => row.getTextContent())
      ),
    textBeforeCaret: () =>
      editor.read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return null;
        const { key, offset } = selection.anchor;
        return $getNodeByKeyOrThrow(key).getTextContent().slice(0, offset);
      }),
    write: (rows: string[]) =>
      editor.update(
        () => {
          const paragraphs = rows.map((text) =>
            $createParagraphNode().append($createTextNode(text))
          );
          $getRoot()
            .clear()
            .append(...paragraphs);
        },
        { discrete: true }
      ),
    clear: () => {
      editor.update(() => void $getRoot().clear(), { discrete: true });
    },
    caret: (row: number, offset: number) =>
      editor.update(
        () => {
          $getRoot().getAllTextNodes()[row]!.select(offset, offset);
        },
        { discrete: true }
      ),
    /** Puts the caret at the start of a row, which can be blank. */
    selectRow: async (row: number) => {
      editor.update(
        () => {
          const node = $getRoot().getChildAtIndex(row);
          if ($isElementNode(node)) node.selectStart();
        },
        { discrete: true }
      );
      await tick();
    },
    type: (text: string) => edit((selection) => selection.insertText(text)),
    enter: () => edit((selection) => void selection.insertParagraph()),
    /** Deletes the letter before the caret, or joins the row with the one above, if there is one. */
    backspace: () =>
      edit(({ anchor }) => {
        const node = anchor.getNode();
        if ($isTextNode(node) && anchor.offset > 0) {
          node.spliceText(anchor.offset - 1, 1, '', true);
          return;
        }
        const row = node.getTopLevelElementOrThrow();
        const above = row.getPreviousSibling();
        if (!$isElementNode(above)) return;
        const last = above.getLastDescendant();
        if ($isTextNode(last)) last.selectEnd();
        else above.selectEnd();
        above.append(...row.getChildren());
        row.remove();
      }),
    removeRow: async (row: number) => {
      editor.update(() => $getRoot().getChildAtIndex(row)?.remove(), {
        discrete: true,
      });
      await tick();
      await tick();
    },
    /** Makes the first two letters of the canvas bold. */
    boldStart: async () => {
      editor.update(
        () => {
          const [text] = $getRoot().getAllTextNodes();
          text?.splitText(2)[0]?.toggleFormat('bold');
        },
        { discrete: true }
      );
      await tick();
      await tick();
    },
    undo: async () => {
      undoManager.undo();
      await tick();
      await tick();
    },
    list: async () => {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
      await tick();
      await tick();
    },
  };
}

/** Someone who can only read. Like the canvas page, it opens the canvas again when the provider asks for that. */
export function openViewer(server: ReturnType<typeof createServer>) {
  let opened = 0;
  const openAgain = () => {
    opened++;
    return openCanvas(server, 'viewer', 500_000 + opened, {
      canWrite: false,
      onDiverged: () => {
        viewer.leave();
        viewer = openAgain();
      },
    });
  };
  let viewer = openAgain();
  return {
    rows: () => viewer.rows(),
    errors: () => viewer.errors,
    timesOpened: () => opened,
  };
}

export type ClientIds = [first: number, second: number];

/** Two people with their carets at the same spot, whose edits reach nobody yet. */
export async function twoPeople(
  rows: string[],
  at: [row: number, offset: number],
  [first, second]: ClientIds = [900_000, 100_001]
) {
  const server = createServer();
  const an = openCanvas(server, 'an', first);
  const binh = openCanvas(server, 'binh', second);
  await settle();
  an.write(rows);
  await settle();
  an.undoManager.clear();
  for (const person of [an, binh]) person.caret(...at);
  await settle();
  server.hold();
  const meet = async () => {
    server.release();
    await settle();
    expect(an.errors).toEqual([]);
    expect(binh.errors).toEqual([]);
    expect(binh.rows()).toEqual(an.rows());
    return an.rows().filter((text) => text !== '');
  };
  return { server, an, binh, meet };
}

/** Which copy stays depends on who has the higher client id, so each case runs both ways. */
export const clientIds: ClientIds[] = [
  [900_000, 100_001],
  [100_000, 900_001],
];
