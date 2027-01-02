// @vitest-environment jsdom
import type { CanvasDocument } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from 'lexical';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  Map as YMap,
  XmlText,
} from 'yjs';

import type {
  LiveStatus,
  LiveStreamRefusal,
  RawLiveUpdate,
} from '@/services/messages/live';

type YjsRow = { batchId: string; update: string };

/** The canvas as the server stores it. The last snapshot saved wins, like the real one. */
const server = vi.hoisted(() => ({
  append: (_row: YjsRow): void | Promise<never> => undefined,
  state: (): string | null | Promise<never> => null,
  claim: () =>
    ({
      claimed: true,
      snapshotJson: null,
      initialMarkdown: 'Plan',
    }) as object | Promise<never>,
  push: (_update: Uint8Array): void => undefined,
  setStream: (_status: LiveStatus): void => undefined,
  refuseStream: (_refusal: LiveStreamRefusal): void => undefined,
  snapshot: '',
  versions: [] as string[],
  canEdit: false,
}));

vi.mock('@/lib/orpc', () => {
  const key = () => ['canvases'];
  return {
    client: {
      canvases: {
        claimBootstrap: async () => server.claim(),
        openYjs: async () => ({
          yjsState: await server.state(),
          yjsWatermark: '0',
        }),
        appendYjs: async (row: YjsRow) => server.append(row),
        setAwareness: async () => undefined,
        clearAwareness: async () => undefined,
        saveSnapshot: async ({ markdown }: { markdown: string }) => {
          server.snapshot = markdown;
          return { saved: true, updatedAt: new Date() };
        },
      },
    },
    orpc: {
      users: {
        getSession: {
          queryOptions: () => ({
            queryKey: ['session'],
            queryFn: () => ({ user: { id: 'an', name: 'An' } }),
          }),
        },
      },
      canvases: {
        get: {
          key,
          queryKey: key,
          queryOptions: () => ({
            queryKey: ['canvas'],
            queryFn: async () => ({ access: { edit: server.canEdit } }),
          }),
        },
        list: { key },
        listVersions: { key },
        createVersion: {
          mutationOptions: (options: object) => ({
            ...options,
            mutationFn: async ({ markdown }: { markdown: string }) => {
              server.versions.push(markdown);
            },
          }),
        },
      },
    },
  };
});

vi.mock('@/services/messages/live', () => ({
  openRawLiveStream: ({
    stream,
    onStatus,
    onUpdate,
    onRefused,
  }: {
    stream: { kind: string };
    onStatus: (status: LiveStatus) => void;
    onUpdate: (update: RawLiveUpdate) => void;
    onRefused: (refusal: LiveStreamRefusal) => void;
  }) => {
    onStatus('live');
    onUpdate({ type: 'rows', rows: [] });
    if (stream.kind === 'canvasYjs') {
      server.push = (update) =>
        onUpdate({
          type: 'changes',
          changes: [{ type: 'upsert', rowId: '1', row: { update } }],
          batch: { txids: ['1'] },
        });
      server.setStream = (status) => {
        onStatus(status);
        // A stream that comes back sends every row again.
        if (status === 'live') onUpdate({ type: 'rows', rows: [] });
      };
      server.refuseStream = (refusal) => {
        onStatus('offline');
        onRefused(refusal);
      };
    }
    return () => undefined;
  },
}));

// The parts around the live editor load data of their own and do not touch its snapshot.
const { passThrough } = vi.hoisted(() => ({
  passThrough: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../canvas-comments-plugin', () => ({
  CanvasCommentsPluginLive: passThrough,
}));
vi.mock('../../canvas-issue-embed', () => ({
  CanvasIssueEmbedRenderer: passThrough,
}));
vi.mock('../../canvas-message-embed', () => ({
  CanvasMessageEmbedRenderer: passThrough,
}));
vi.mock('../../canvas-presence-avatars', () => ({
  CanvasPresenceAvatars: () => null,
}));
vi.mock('../canvas-editor-comments', () => ({
  CanvasEditorComments: () => null,
}));
vi.mock('../../canvas-history-panel-sync', () => ({
  CanvasHistoryPanelSync: () => null,
}));
vi.mock('../canvas-editor-outline', () => ({
  CanvasEditorOutline: () => null,
}));
vi.mock('../canvas-editor-plugins', () => ({
  CanvasEditorPlugins: () => null,
}));
vi.mock('../canvas-editor-share-prompt', () => ({
  CanvasEditorSharePrompt: () => null,
}));
vi.mock('../canvas-snapshot-preview', () => ({
  CanvasSnapshotPreview: () => <p>Saved copy</p>,
}));
vi.mock('@/services/workspaces/hooks', () => ({
  useWorkspaceMembers: () => ({ data: [] }),
}));
vi.mock('../../canvas-templates', () => ({ CanvasTemplatePicker: () => null }));

import { CanvasCollabProvider } from '../../canvas-collab-provider';
import { CanvasEditor } from '../canvas-editor';
import { CanvasEditorDocument } from '../canvas-editor-document';

// Loaded up front, so the editor's own dynamic import of it resolves within `settle`.
await import('../../canvas-save-version-dialog');

const SNAPSHOT_DELAY_MS = 30_000;

const canvas = {
  id: 'c1',
  title: 'Launch plan',
  roomId: 'r1',
  snapshotJson: null,
  markdown: '',
  access: { edit: true, comment: true, manageSharing: false },
} as unknown as CanvasDocument;

let doc: Doc;
let editor: LexicalEditor | null;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(0);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.stubGlobal('reportError', vi.fn());
  doc = new Doc();
  editor = null;
  server.append = ({ update }) =>
    applyUpdate(doc, Buffer.from(update, 'base64'));
  server.state = () => Buffer.from(encodeStateAsUpdate(doc)).toString('base64');
  server.snapshot = '';
  server.versions = [];
  server.canEdit = false;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openCanvas({
  savingVersion = false,
  edit = true,
  markdown = '',
  onLiveLoadingChange = (_loading: boolean): void => undefined,
} = {}) {
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <CanvasCollabProvider
        opening={{
          data: {
            state: { yjsState: null, yjsWatermark: '0' },
            readAt: Date.now(),
          },
          isError: false,
          error: null,
          refetch: () => undefined,
        }}
        fallback={null}
      >
        <CanvasEditorDocument
          canvas={{ ...canvas, markdown, access: { ...canvas.access, edit } }}
          active
          fallback={null}
          namesAtMount={new Map()}
          presenceSlot={null}
          tocSlot={null}
          compactTocSlot={null}
          insertBarSlot={null}
          commentsOpen={false}
          onCommentsOpenChange={() => undefined}
          historyOpen={false}
          onHistoryOpenChange={() => undefined}
          savingVersion={savingVersion}
          onSavingVersionChange={() => undefined}
          onStatusChange={() => undefined}
          onLiveLoadingChange={onLiveLoadingChange}
          previewId={null}
          onPreviewIdChange={() => undefined}
          onEditorChange={(next) => {
            editor = next;
          }}
        />
      </CanvasCollabProvider>
    </QueryClientProvider>
  );
  await settle();
  return view;
}

async function writeRow(text: string) {
  act(() =>
    editor!.update(
      () => {
        $getRoot().append($createParagraphNode().append($createTextNode(text)));
      },
      { discrete: true }
    )
  );
  await settle();
}

const rowOf = (type: string, text: string) => {
  const row = new XmlText();
  row.setAttribute('__type', type);
  const textNode = new YMap();
  textNode.set('__type', 'text');
  row.insertEmbed(0, textNode);
  row.insert(1, text);
  return row;
};

const addRow = (target: Doc, row: XmlText) => {
  const root = target.get('root', XmlText);
  root.insertEmbed(root.length, row);
  return encodeStateAsUpdate(target);
};

/** Someone else adds a row, and their own client saves the canvas with it. */
async function peerWritesAndSaves(text: string) {
  server.push(addRow(doc, rowOf('paragraph', text)));
  server.snapshot = `${server.snapshot}\n\n${text}`;
  await settle();
}

/** An edit this editor cannot show, which stops it from showing any later one. */
async function breakEditor() {
  const peer = new Doc();
  applyUpdate(peer, encodeStateAsUpdate(doc));
  server.push(addRow(peer, rowOf('unknown-node', '')));
  await settle();
}

async function pass(ms: number) {
  await act(async () => vi.advanceTimersByTime(ms));
  await settle();
}

const storedRows = () => doc.get('root', XmlText).toString();

it('saves the canvas 30 seconds after the last edit, with what others wrote', async () => {
  await openCanvas();
  await writeRow('mine');
  await peerWritesAndSaves('theirs');
  await pass(SNAPSHOT_DELAY_MS);
  expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
});

it('saves nothing from an editor that failed and was reopened', async () => {
  await openCanvas();
  await writeRow('mine');
  server.snapshot = 'saved by someone else';
  await breakEditor();
  expect(editor!.read(() => $getRoot().getTextContent())).toContain('mine');
  expect(server.snapshot).toBe('saved by someone else');
  expect(storedRows()).toContain('mine');
});

it.each([
  ['its timer runs out', () => pass(SNAPSHOT_DELAY_MS)],
  [
    'the page closes',
    async () => {
      window.dispatchEvent(new Event('pagehide'));
      await settle();
    },
  ],
  [
    'the canvas closes',
    async () => {
      cleanup();
      await settle();
    },
  ],
])(
  'saves nothing from an editor that failed twice when %s',
  async (_when, trigger) => {
    await openCanvas();
    await breakEditor();
    await writeRow('mine');
    await breakEditor();
    screen.getByText('Live editing paused');

    server.snapshot = 'Plan\n\nmine';
    await peerWritesAndSaves('theirs');
    await trigger();
    expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
    expect(storedRows()).toContain('mine');
  }
);

async function setStream(status: LiveStatus) {
  await act(async () => server.setStream(status));
  await settle();
}

/** Someone else adds a row this editor never gets, and their own client saves the canvas with it. */
function peerWritesUnseen(text: string) {
  addRow(doc, rowOf('paragraph', text));
  server.snapshot = `${server.snapshot}\n\n${text}`;
}

const closeCanvas = async () => {
  cleanup();
  await settle();
};

it.each([
  ['its timer runs out', () => pass(SNAPSHOT_DELAY_MS)],
  ['the canvas closes', closeCanvas],
])('saves nothing from an offline editor when %s', async (_when, trigger) => {
  await openCanvas();
  await writeRow('mine');
  await setStream('offline');
  server.snapshot = 'Plan\n\nmine';
  peerWritesUnseen('theirs');
  await trigger();
  expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
});

it('saves an edit made before the connection dropped once it is back, with what others wrote', async () => {
  await openCanvas();
  await writeRow('mine');
  await setStream('offline');
  peerWritesUnseen('theirs');
  await pass(SNAPSHOT_DELAY_MS);
  server.snapshot = '';
  await setStream('live');
  await pass(SNAPSHOT_DELAY_MS);
  expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
});

it('saves nothing from an editor that is still reading what it missed', async () => {
  await openCanvas();
  await writeRow('mine');
  await setStream('offline');
  server.snapshot = 'Plan\n\nmine';
  peerWritesUnseen('theirs');
  server.state = () => new Promise<never>(() => undefined);
  await setStream('live');
  await closeCanvas();
  expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
});

it('saves nothing from an editor whose stream was refused', async () => {
  await openCanvas();
  await writeRow('mine');
  await act(async () => server.refuseStream('REALTIME_UNAVAILABLE'));
  await settle();
  screen.getByText('Live editing paused');
  server.snapshot = 'Plan\n\nmine';
  peerWritesUnseen('theirs');
  await closeCanvas();
  expect(server.snapshot).toBe('Plan\n\nmine\n\ntheirs');
});

it('saves nothing from an editor whose edit was refused', async () => {
  await openCanvas();
  server.append = () => {
    throw new ORPCError('CANVAS_YJS_SIZE_LIMIT');
  };
  await writeRow('refused');
  screen.getByText('Live editing paused');
  server.snapshot = 'Plan';
  await closeCanvas();
  expect(server.snapshot).toBe('Plan');
});

it('saves nothing from an editor whose seed lost to another one', async () => {
  let rejectSeed = (): void => undefined;
  const append = server.append;
  server.append = () =>
    new Promise<never>((_resolve, reject) => {
      rejectSeed = () => reject(new ORPCError('already_seeded'));
    });
  await openCanvas();
  // What someone types before the server has the seed would go with it.
  expect(editor).toBeNull();
  server.append = append;
  server.snapshot = 'the seed that won';
  rejectSeed();
  await pass(SNAPSHOT_DELAY_MS);
  expect(server.snapshot).toBe('the seed that won');
});

const saveVersion = async () => {
  fireEvent.submit(screen.getByLabelText('Name').closest('form')!);
  await settle();
};

it('saves a version of the canvas while it is live', async () => {
  await openCanvas({ savingVersion: true });
  await writeRow('mine');
  await saveVersion();
  expect(server.versions).toEqual(['Plan\n\nmine']);
});

it.each([
  ['is offline', () => setStream('offline')],
  [
    'failed twice',
    async () => {
      await breakEditor();
      await breakEditor();
    },
  ],
])('saves no version from an editor that %s', async (_state, stop) => {
  await openCanvas({ savingVersion: true });
  await stop();
  peerWritesUnseen('theirs');
  const button = screen.getByRole<HTMLButtonElement>('button', {
    name: /Save version/,
  });
  fireEvent.click(button);
  await settle();
  expect(server.versions).toEqual([]);
});

const claimed = server.claim;
const hiddenEditor = () => screen.queryByRole('textbox') === null;
const shownText = () => editor?.read(() => $getRoot().getTextContent());

it('keeps the canvas loading while the first save is slow, then opens it', async () => {
  const store = server.append;
  let finish = (): void => undefined;
  server.append = (row) =>
    new Promise<never>((resolve) => {
      finish = () => {
        void store(row);
        resolve(undefined as never);
      };
    });
  await openCanvas();
  await pass(10_000);
  expect(editor).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  finish();
  await settle();
  expect(shownText()).toBe('Plan');
  expect(editor!.isEditable()).toBe(true);
});

it('shows the canvas and says why nobody can type while the first save fails', async () => {
  const store = server.append;
  server.append = () => Promise.reject(new Error('Failed to fetch'));
  await openCanvas();
  await pass(250);
  screen.getByText('Reconnecting to live collaboration…');
  expect(shownText()).toBe('Plan');
  expect(editor!.isEditable()).toBe(false);

  server.append = store;
  await pass(5000);
  expect(screen.queryByRole('status')).toBeNull();
  expect(editor!.isEditable()).toBe(true);
  expect(storedRows()).toContain('Plan');
});

it('offers a retry when the server fails before the first save', async () => {
  server.claim = () => Promise.reject(new ORPCError('INTERNAL_SERVER_ERROR'));
  try {
    await openCanvas();
    screen.getByText("Couldn't open live editing");
    expect(hiddenEditor()).toBe(true);
  } finally {
    server.claim = claimed;
  }
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await settle();
  expect(shownText()).toBe('Plan');
  expect(editor!.isEditable()).toBe(true);
});

it('shows the canvas and the reason when the server refuses the first save', async () => {
  server.append = () => {
    throw new ORPCError('CANVAS_YJS_SIZE_LIMIT');
  };
  await openCanvas();
  screen.getByText('Live editing paused');
  expect(shownText()).toBe('Plan');
  expect(editor!.isEditable()).toBe(false);
});

it('opens a canvas nobody has saved yet for someone who may only read it', async () => {
  const claim = vi.fn(claimed);
  server.claim = claim;
  await openCanvas({ edit: false });
  server.claim = claimed;
  expect(claim).not.toHaveBeenCalled();
  expect(editor!.isEditable()).toBe(false);
  server.push(addRow(doc, rowOf('paragraph', 'Plan')));
  await settle();
  expect(shownText()).toBe('Plan');
});

it('keeps the saved copy up for a reader until the live document has content', async () => {
  const onLiveLoadingChange = vi.fn();
  await openCanvas({ edit: false, markdown: 'Plan', onLiveLoadingChange });
  expect(onLiveLoadingChange).toHaveBeenLastCalledWith(true);

  server.push(addRow(doc, rowOf('paragraph', 'Plan')));
  await settle();
  expect(onLiveLoadingChange).toHaveBeenLastCalledWith(false);
  expect(shownText()).toBe('Plan');
});

it('keeps the saved copy up when edit access goes away before the first copy is claimed', async () => {
  const onLiveLoadingChange = vi.fn();
  server.claim = () => ({
    claimed: false,
    snapshotJson: null,
    initialMarkdown: null,
  });
  await openCanvas({ markdown: 'Plan', onLiveLoadingChange });
  server.claim = claimed;
  expect(onLiveLoadingChange).toHaveBeenLastCalledWith(true);

  server.push(addRow(doc, rowOf('paragraph', 'Plan')));
  await settle();
  expect(onLiveLoadingChange).toHaveBeenLastCalledWith(false);
});

it('claims the first copy again when edit access came back after a refusal', async () => {
  const onLiveLoadingChange = vi.fn();
  server.canEdit = true;
  server.claim = () => {
    server.claim = claimed;
    return { claimed: false, snapshotJson: null, initialMarkdown: null };
  };
  await openCanvas({ markdown: 'Plan', onLiveLoadingChange });
  await settle();
  expect(onLiveLoadingChange).toHaveBeenLastCalledWith(false);
  expect(shownText()).toBe('Plan');
  expect(editor!.isEditable()).toBe(true);
});

it('sends what a reader types once they may edit', async () => {
  const queryClient = new QueryClient();
  const tree = (edit: boolean) => (
    <QueryClientProvider client={queryClient}>
      <CanvasEditor
        canvas={{
          ...canvas,
          markdown: 'Plan',
          access: { ...canvas.access, edit },
        }}
        opening={{
          data: {
            state: { yjsState: null, yjsWatermark: '0' },
            readAt: Date.now(),
          },
          isError: false,
          error: null,
          refetch: () => undefined,
        }}
        fallback={null}
        presenceSlot={null}
        tocSlot={null}
        compactTocSlot={null}
        insertBarSlot={null}
        commentsOpen={false}
        onCommentsOpenChange={() => undefined}
        historyOpen={false}
        onHistoryOpenChange={() => undefined}
        savingVersion={false}
        onSavingVersionChange={() => undefined}
        onStatusChange={() => undefined}
        onEditorChange={(next) => {
          editor = next;
        }}
      />
    </QueryClientProvider>
  );
  const view = render(tree(false));
  await settle();
  screen.getByText('Saved copy');

  view.rerender(tree(true));
  await settle();
  await writeRow('Typed after');
  act(() => vi.advanceTimersByTime(1000));
  await settle();
  const stored = doc.get('root', XmlText).toString();
  expect(stored).toContain('Plan');
  expect(stored).toContain('Typed after');
});
