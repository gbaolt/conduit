'use client';

import { useQuery } from '@tanstack/react-query';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { ListDesktopRedirect } from '@/components/list-view';
import { RoomPageSkeleton } from '@/features/rooms/components/room-skeletons';
import { useLandingRestore } from '@/lib/landing-restore';
import { channelsQuery } from '@/services/channels/queries';

function RestoreRedirect({ href }: { href: string }) {
  const router = useRouter();

  useEffect(() => {
    router.replace(href as Route);
  }, [href, router]);

  return null;
}

/**
 * Opens the page the user last had open when the browser loads `/`, on any width. Otherwise it opens the
 * default channel, and a phone stays on `/`, where the channel list fills the screen. Until a page opens, the
 * page keeps the room skeleton the layout showed, so it never goes blank.
 */
export function DefaultChannelRedirect() {
  const { data: channels } = useQuery(channelsQuery);
  const restore = useLandingRestore();
  const defaultChannelId = channels?.find((channel) => channel.isDefault)?.id;

  return (
    <>
      {typeof restore === 'object' ? (
        <RestoreRedirect href={restore.path} />
      ) : (
        restore === 'none' &&
        defaultChannelId && (
          <ListDesktopRedirect
            href={`/channels/${defaultChannelId}` as Route}
          />
        )
      )}
      <RoomPageSkeleton />
    </>
  );
}
