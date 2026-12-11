'use client';

import { Button } from '@conduit/ui/components/button';
import { DropdownMenuItem } from '@conduit/ui/components/dropdown-menu';
import {
  IconAdjustmentsHorizontal,
  IconDots,
  IconHash,
  IconLock,
  IconUsers,
} from '@tabler/icons-react';
import { useSuspenseQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { ListBackLink } from '@/components/list-view';
import { RoomStarButton } from '@/features/rooms/components/room-star-button';
import { useActivateRoomWorkspace } from '@/features/rooms/hooks/use-activate-room-workspace';
import { roomQuery } from '@/services/rooms/queries';

import { useChannelDialogs } from '../../context/channel-dialogs-provider';
import { ChannelActionsDropdown } from '../actions/channel-actions';
import { ArchivedBanner } from './archived-banner';

export function ChannelArchivedBanner({ roomId }: { roomId: string }) {
  const { data: channel } = useSuspenseQuery(roomQuery(roomId));
  return <ArchivedBanner channel={channel} />;
}

/** The `+` menu's Customize tabs row for a channel: it opens the channel's details on the Tabs page. */
export function ChannelCustomizeTabsItem({ roomId }: { roomId: string }) {
  const { data: channel } = useSuspenseQuery(roomQuery(roomId));
  const { open } = useChannelDialogs();

  return (
    <DropdownMenuItem
      onClick={() => open({ kind: 'details', channel, tab: 'tabs' })}
    >
      <IconAdjustmentsHorizontal data-slot="icon" />
      Customize tabs
    </DropdownMenuItem>
  );
}

export function ChannelHeader({
  roomId,
  children,
  menu,
  showArchivedBanner = true,
}: {
  roomId: string;
  /** Buttons that other features add before the member count, such as the pinned list. */
  children?: ReactNode;
  /** Rows that other features add to the actions menu, such as Summarize channel. */
  menu?: ReactNode;
  /** Render the archived banner below the header. ChannelPage places it under the view tabs instead. */
  showArchivedBanner?: boolean;
}) {
  const { data: channel } = useSuspenseQuery(roomQuery(roomId));
  const { open } = useChannelDialogs();
  const Glyph = channel.visibility === 'private' ? IconLock : IconHash;

  useActivateRoomWorkspace(roomId, channel.organizationId);

  return (
    <>
      <header className="flex min-h-12 shrink-0 items-center gap-1.5 p-2">
        <ListBackLink />
        <div className="min-w-0 flex-1">
          <h1 className="min-w-0 text-sm font-semibold">
            <RoomStarButton room={channel} />
            <Button
              variant="ghost"
              size="sm"
              className="max-w-full text-base font-semibold"
              onClick={() => open({ kind: 'details', channel })}
            >
              <Glyph data-icon="inline-start" />
              <span className="truncate">{channel.name}</span>
            </Button>
          </h1>
          {channel.topic && (
            <p className="text-muted-foreground truncate px-2 text-xs">
              {channel.topic}
            </p>
          )}
        </div>
        {children}
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${channel.memberCount} members`}
          onClick={() => open({ kind: 'details', channel, tab: 'members' })}
        >
          <IconUsers />
          {channel.memberCount}
        </Button>
        <ChannelActionsDropdown
          channel={channel}
          extra={menu}
          trigger={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for #${channel.name}`}
            />
          }
        >
          <IconDots />
        </ChannelActionsDropdown>
      </header>
      {showArchivedBanner && <ArchivedBanner channel={channel} />}
    </>
  );
}
