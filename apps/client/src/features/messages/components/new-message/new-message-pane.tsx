'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { ComposerSkeleton } from '@/components/composer/composer-skeleton';
import { useCompose } from '@/hooks/use-compose';

// `loading` gives the pane its own Suspense boundary, so fetching the composer never suspends the sidebar's.
const NewMessage = dynamic(
  () => import('./new-message').then((mod) => mod.NewMessage),
  { loading: NewMessagePaneLoading }
);

function NewMessagePaneLoading() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-12 shrink-0 items-center border-b px-4 py-1.5">
        <h1 className="text-sm font-semibold">New message</h1>
      </header>
      <div className="mt-auto px-4 pb-4">
        <ComposerSkeleton />
      </div>
    </div>
  );
}

/** The main pane: New message while `?compose` is set, the route's page otherwise. The composer loads the first time it opens. */
export function NewMessagePane({ children }: { children: ReactNode }) {
  const [compose] = useCompose();
  return compose ? <NewMessage /> : children;
}
