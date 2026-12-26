import type { OpenCanvasYjsResult } from '@conduit/contract';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { openYjsMock } = vi.hoisted(() => ({
  openYjsMock: vi.fn<() => Promise<OpenCanvasYjsResult>>(),
}));

vi.mock('@/lib/orpc', () => ({
  client: {
    canvases: {
      openYjs: openYjsMock,
    },
  },
  orpc: {
    canvases: {
      openYjs: {
        key: ({ input }: { input: { canvasId: string } }) =>
          ['canvases', 'openYjs', input] as const,
      },
    },
  },
}));

import { canvasYjsOpeningQuery } from '@/services/canvases/queries';

import {
  CanvasCollabProvider,
  type CanvasYjsOpening,
} from '../canvas-collab-provider';

const checkpoint = (yjsWatermark: string): OpenCanvasYjsResult => ({
  yjsState: null,
  yjsWatermark,
});

function findElement(
  node: ReactNode,
  predicate: (
    el: ReactElement<{ children?: ReactNode; onRetry?: () => void }>
  ) => boolean
): ReactElement<{ children?: ReactNode; onRetry?: () => void }> | null {
  if (!isValidElement<{ children?: ReactNode; onRetry?: () => void }>(node)) {
    return null;
  }
  if (predicate(node)) return node;
  const children = node.props.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }
  return findElement(children, predicate);
}

async function waitForObserver<TResult>(
  observer: {
    getCurrentResult: () => TResult;
    subscribe: (listener: (result: TResult) => void) => () => void;
  },
  predicate: (result: TResult) => boolean
) {
  const current = observer.getCurrentResult();
  if (predicate(current)) return current;
  return new Promise<TResult>((resolve) => {
    const unsubscribe = observer.subscribe((result) => {
      if (predicate(result)) {
        unsubscribe();
        resolve(result);
      }
    });
  });
}

describe('canvasYjsOpeningQuery + CanvasCollabProvider', () => {
  beforeEach(() => {
    openYjsMock.mockReset();
  });

  it('reads the document again on immediate reopen with a new openingId instead of reusing the last state', async () => {
    const queryClient = new QueryClient();
    openYjsMock
      .mockResolvedValueOnce(checkpoint('1'))
      .mockResolvedValueOnce(checkpoint('2'));

    const firstOptions = canvasYjsOpeningQuery('c1', 'opening-1');
    expect(firstOptions.staleTime).toBe(0);
    expect(firstOptions.gcTime).toBe(0);
    expect(firstOptions.retry).toBe(false);
    expect(firstOptions.refetchOnMount).toBe(false);
    expect(firstOptions.refetchOnWindowFocus).toBe(false);
    expect(firstOptions.refetchOnReconnect).toBe(false);

    const firstObserver = new QueryObserver(queryClient, firstOptions);
    const firstUnsub = firstObserver.subscribe(() => {});
    const firstResult = await waitForObserver(
      firstObserver,
      (r) => !r.isPending
    );
    expect(firstResult.data?.state).toEqual(checkpoint('1'));
    expect(openYjsMock).toHaveBeenCalledTimes(1);

    // Unmount and immediately reopen the same canvas with a new openingId before any GC timer fires.
    firstUnsub();
    firstObserver.destroy();

    const secondOptions = canvasYjsOpeningQuery('c1', 'opening-2');
    expect(secondOptions.queryKey).not.toEqual(firstOptions.queryKey);

    const secondObserver = new QueryObserver(queryClient, secondOptions);
    const secondUnsub = secondObserver.subscribe(() => {});
    const secondResult = await waitForObserver(
      secondObserver,
      (r) => !r.isPending
    );

    expect(openYjsMock).toHaveBeenCalledTimes(2);
    expect(secondResult.data?.state).toEqual(checkpoint('2'));

    secondUnsub();
    secondObserver.destroy();
    queryClient.clear();
  });

  it('keeps an initial open error visible without duplicate fetching and retries only when Retry is clicked', async () => {
    const queryClient = new QueryClient();
    openYjsMock
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(checkpoint('3'));

    const observer = new QueryObserver(
      queryClient,
      canvasYjsOpeningQuery('c1', 'opening-error')
    );
    const unsubscribe = observer.subscribe(() => {});
    const failed = await waitForObserver(observer, (r) => r.isError);

    expect(openYjsMock).toHaveBeenCalledTimes(1);

    // Rendering CanvasCollabProvider with the opening-scoped error state must not start a duplicate fetch.
    const opening: CanvasYjsOpening = failed;
    const html = renderToStaticMarkup(
      <CanvasCollabProvider opening={opening} fallback={<div>loading</div>}>
        <div>editor</div>
      </CanvasCollabProvider>
    );
    expect(html).toContain('Couldn&#x27;t open live editing');
    expect(html).toContain('Retry');
    expect(openYjsMock).toHaveBeenCalledTimes(1);

    // Clicking Retry triggers a single refetch that recovers the opening.
    const tree = CanvasCollabProvider({
      opening,
      fallback: <div>loading</div>,
      children: <div>editor</div>,
    });
    const retryButton = findElement(
      tree,
      (el) => typeof el.props.onRetry === 'function'
    );
    expect(retryButton).not.toBeNull();

    retryButton?.props.onRetry?.();
    const recovered = await waitForObserver(
      observer,
      (r) => !r.isError && r.data !== undefined
    );

    expect(openYjsMock).toHaveBeenCalledTimes(2);
    expect(recovered.data?.state).toEqual(checkpoint('3'));

    unsubscribe();
    observer.destroy();
    queryClient.clear();
  });

  it('renders again when the document arrives after a parent read the error and before a child reads the data', async () => {
    const queryClient = new QueryClient();
    openYjsMock.mockResolvedValueOnce(checkpoint('1'));
    const observer = new QueryObserver(
      queryClient,
      canvasYjsOpeningQuery('c1', 'read-in-two-places')
    );
    const render = vi.fn();
    const unsubscribe = observer.subscribe(render);

    // What `useQuery` returns: it remembers which fields a render reads.
    const opening = observer.trackResult(observer.getCurrentResult());
    expect(opening.isError).toBe(false);
    render.mockClear();
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().data?.state).toEqual(checkpoint('1'))
    );
    await new Promise((resolve) => setTimeout(resolve));

    expect(opening.data).toBeUndefined();
    expect(render).toHaveBeenCalled();

    unsubscribe();
    queryClient.clear();
  });

  it('evicts the cached state on deactivation cleanup so an immediate state-preserving reopen cannot reuse it', async () => {
    const queryClient = new QueryClient();
    openYjsMock
      .mockResolvedValueOnce(checkpoint('1'))
      .mockResolvedValueOnce(checkpoint('2'));

    const options = canvasYjsOpeningQuery('c1', 'preserved-opening');
    const firstObserver = new QueryObserver(queryClient, options);
    const firstUnsub = firstObserver.subscribe(() => {});
    const firstResult = await waitForObserver(
      firstObserver,
      (r) => !r.isPending
    );
    expect(firstResult.data?.state).toEqual(checkpoint('1'));
    expect(openYjsMock).toHaveBeenCalledTimes(1);

    // Simulate Next.js Cache Components (<Activity>) hiding the route: effect cleanup purges the query synchronously.
    firstUnsub();
    firstObserver.destroy();
    queryClient.removeQueries({ queryKey: options.queryKey, exact: true });

    // Even if a re-activated tree re-subscribes immediately with the same key before state rotates, it fetches fresh.
    const secondObserver = new QueryObserver(queryClient, options);
    const secondUnsub = secondObserver.subscribe(() => {});
    expect(secondObserver.getCurrentResult().data).toBeUndefined();
    const secondResult = await waitForObserver(
      secondObserver,
      (r) => !r.isPending
    );

    expect(openYjsMock).toHaveBeenCalledTimes(2);
    expect(secondResult.data?.state).toEqual(checkpoint('2'));

    secondUnsub();
    secondObserver.destroy();
    queryClient.clear();
  });
});
