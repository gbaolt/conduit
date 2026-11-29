import type { CanvasActivityRow } from '@conduit/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { streams } = vi.hoisted(() => ({
  streams: new Map<string, (rows: CanvasActivityRow[]) => void>(),
}));

vi.mock('@/services/messages/live', () => ({
  useLiveRows: (
    spec: { kind: string; canvasId: string },
    _schema: unknown,
    onRows: (rows: CanvasActivityRow[]) => void
  ) => {
    streams.set(`${spec.kind}:${spec.canvasId}`, onRows);
    return 'live';
  },
}));

vi.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [{}],
}));

vi.mock('@/lib/orpc', () => {
  const procedure = (name: string) => ({
    key: ({ input }: { input: unknown }) => ['canvases', name, input],
    queryOptions: ({ input }: { input: unknown }) => ({
      queryKey: ['canvases', name, input],
    }),
    mutationOptions: (options: unknown) => options,
  });
  return {
    client: {},
    orpc: {
      canvases: new Proxy({}, { get: (_, name: string) => procedure(name) }),
    },
  };
});

import { canvasCommentsQuery } from '@/services/canvases/queries';

import { CanvasCommentsPluginLive } from '../canvas-comments-plugin';
import { CanvasHistoryPanelSync } from '../canvas-history-panel-sync';

const commentsKey = canvasCommentsQuery('c1').queryKey;
const versionsKey = ['canvases', 'listVersions', { canvasId: 'c1' }];

let queryClient: QueryClient;

function mount(node: ReactNode) {
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>{node}</QueryClientProvider>
  );
  const onRows = streams.get('canvasActivity:c1');
  if (!onRows) throw new Error('canvasActivity stream was not opened');
  return (commentsRevision: number, versionsRevision: number) =>
    onRows([{ commentsRevision, versionsRevision }]);
}

function freshen() {
  queryClient.setQueryData(commentsKey, []);
  queryClient.setQueryData(versionsKey, { pages: [], pageParams: [] });
}

const stale = (queryKey: readonly unknown[]) =>
  queryClient.getQueryState(queryKey)?.isInvalidated ?? false;

beforeEach(() => {
  streams.clear();
  queryClient = new QueryClient();
  freshen();
});

describe('CanvasCommentsPluginLive', () => {
  const push = () =>
    mount(
      <CanvasCommentsPluginLive
        canvasId="c1"
        canComment
        panelOpen={false}
        onPanelOpenChange={() => {}}
      >
        {null}
      </CanvasCommentsPluginLive>
    );

  it('refetches the comments on the first baseline', () => {
    push()(3, 7);
    expect(stale(commentsKey)).toBe(true);
  });

  it('refetches the comments when commentsRevision moves', () => {
    const send = push();
    send(3, 7);
    freshen();
    send(4, 7);
    expect(stale(commentsKey)).toBe(true);
  });

  it('leaves the comments alone when commentsRevision is unchanged', () => {
    const send = push();
    send(3, 7);
    freshen();
    send(3, 8);
    send(3, 8);
    expect(stale(commentsKey)).toBe(false);
  });
});

describe('CanvasHistoryPanelSync', () => {
  const push = () => mount(<CanvasHistoryPanelSync canvasId="c1" />);

  it('refetches the versions on the first baseline', () => {
    push()(3, 7);
    expect(stale(versionsKey)).toBe(true);
  });

  it('refetches the versions when versionsRevision moves', () => {
    const send = push();
    send(3, 7);
    freshen();
    send(3, 8);
    expect(stale(versionsKey)).toBe(true);
  });

  it('leaves the versions alone when versionsRevision is unchanged', () => {
    const send = push();
    send(3, 7);
    freshen();
    send(4, 7);
    send(4, 7);
    expect(stale(versionsKey)).toBe(false);
  });
});
