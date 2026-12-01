import type { QueryClient } from '@tanstack/react-query';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { cache, type ReactNode } from 'react';

import { createQueryClient } from './client';
import { DocumentHydration } from './document-hydration';

export const getQueryClient = cache(createQueryClient);

/**
 * Whether the browser is loading a whole document: a first visit, a reload, or a link opened in a new tab.
 * A soft navigation or a link prefetch fetches the RSC payload with `fetch()`, which sends another mode, and
 * the browser's query cache already serves it, so prefetching there would only repeat the API call.
 * Next strips its own `rsc` headers before `headers()`, so this reads the browser's Fetch Metadata instead.
 * A request without the header is treated as a document, which prefetches as before.
 */
async function isDocumentRequest() {
  const mode = (await headers()).get('sec-fetch-mode');
  return mode === null || mode === 'navigate';
}

export async function HydrateClient(props: {
  children: React.ReactNode;
  client: QueryClient;
}) {
  // dehydrate() stamps Date.now(), which Next only allows once the render is known to be per-request.
  await connection();
  return (
    <HydrationBoundary state={dehydrate(props.client)}>
      {props.children}
    </HydrationBoundary>
  );
}

/**
 * Server-fetches what `children` read and hydrates it, but only on a document load. On a soft navigation
 * `children` render at once from the browser's query cache, and the server fetches nothing. `load` runs
 * against the request's query client. A `Suspense` above it shows while a document load waits for `load`.
 */
export function Prefetch({
  load,
  children,
}: {
  load: (client: QueryClient) => Promise<unknown>;
  children: ReactNode;
}) {
  return (
    <DocumentHydration state={documentState(load)}>
      {children}
    </DocumentHydration>
  );
}

async function documentState(load: (client: QueryClient) => Promise<unknown>) {
  const client = getQueryClient();
  const before = new Map(
    client
      .getQueryCache()
      .getAll()
      .map((query) => [query.queryHash, query.state.dataUpdatedAt])
  );
  if (await isDocumentRequest()) await load(client);
  await connection();
  // Only what `load` fetched. The layouts hydrate their own queries, and one still in flight here is theirs.
  return dehydrate(client, {
    shouldDehydrateQuery: (query) =>
      query.state.status === 'success' &&
      before.get(query.queryHash) !== query.state.dataUpdatedAt,
  });
}
