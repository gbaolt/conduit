'use client';

import { canChannel, type Room, type RoomMember } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { IconPlus } from '@tabler/icons-react';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';

import { UserAvatar } from '@/components/user-avatar';
import { sessionQuery } from '@/services/auth/queries';
import { roomMembersQuery, roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

import { useChannelDialogs } from '../context/channel-dialogs-provider';
import {
  channelOrigin,
  type ChannelSeat,
  channelSeats,
} from '../lib/channel-intro';

/** Past this many characters a channel name is set smaller, so most still fit on one line. */
const LONG_NAME = 20;

function ChannelIntroSeat({
  seat,
  onAdd,
}: {
  seat: ChannelSeat;
  onAdd?: () => void;
}) {
  const square =
    'bg-muted text-muted-foreground relative flex size-(--seat) items-center justify-center rounded-md text-sm font-semibold';

  switch (seat.kind) {
    case 'member':
      return (
        <UserAvatar
          name={seat.member.name}
          image={seat.member.image}
          loadSize={56}
          className={square}
        />
      );
    case 'more':
      return <span className={square}>+{seat.count}</span>;
    case 'empty':
      if (!onAdd) return <span className={square} />;
      return (
        <Button
          variant="ghost"
          size="icon"
          tabIndex={-1}
          className={cn(square, 'group/seat border-0')}
          // The `#` is hidden from screen readers, so focus must not land in it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onAdd}
        >
          {/* The first empty seat always shows its plus. The others show it on hover. */}
          <IconPlus className="opacity-0 transition-opacity group-first-of-type/seat:opacity-100 group-hover/seat:opacity-100" />
        </Button>
      );
  }
}

/**
 * The channel's `#`, drawn from its members. The bars run between the seats, and a private channel closes
 * them into a box. It repeats what the text and the Add people button say, so it is hidden from screen readers.
 */
function ChannelIntroHash({
  visibility,
  members,
  onAdd,
}: {
  visibility: Room['visibility'];
  members: RoomMember[] | undefined;
  onAdd?: () => void;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        'relative grid shrink-0 grid-cols-[repeat(3,var(--seat))] gap-(--gap) p-(--edge)',
        '[--bar:4px] [--gap:13px] [--seat:36px]',
        '@2xl:[--bar:6px] @2xl:[--gap:18px] @2xl:[--seat:56px]',
        '[--bar-at:calc(var(--edge)+var(--seat)+(var(--gap)-var(--bar))/2)] [--bar-span:calc(var(--seat)+var(--gap)+var(--bar))]',
        'before:border-primary before:pointer-events-none before:absolute before:inset-y-0 before:left-(--bar-at) before:w-(--bar-span) before:-skew-x-6 before:border-x-(length:--bar)',
        'after:border-primary after:pointer-events-none after:absolute after:inset-x-0 after:top-(--bar-at) after:h-(--bar-span) after:border-y-(length:--bar)',
        // The outer rows follow the 6 degree slant of the bars.
        '[--shift:calc((var(--seat)+var(--gap))*tan(6deg))] [&>:nth-child(-n+3)]:left-(--shift) [&>:nth-child(n+7)]:-left-(--shift)',
        visibility === 'private'
          ? 'outline-primary rounded-xl outline-(length:--bar) -outline-offset-(--bar) outline-solid [--edge:15px] @2xl:[--edge:22px]'
          : '[--edge:11px] @2xl:[--edge:16px]'
      )}
    >
      {channelSeats(members ?? []).map((seat, index) => (
        <ChannelIntroSeat
          key={seat.kind === 'member' ? seat.member.userId : index}
          seat={seat}
          onAdd={members && onAdd}
        />
      ))}
    </div>
  );
}

/** The first thing in a channel's log, above its first message. */
export function ChannelIntro({ roomId }: { roomId: string }) {
  const { data: channel } = useSuspenseQuery(roomQuery(roomId));
  const {
    data: members,
    isPending,
    isLoadingError,
  } = useQuery(roomMembersQuery(roomId));
  const { data: session } = useQuery(sessionQuery);
  const { open } = useChannelDialogs();
  const workspaceRole = useWorkspaceRole();

  const canAddPeople = canChannel('addMembers', workspaceRole, channel);
  const canEdit = canChannel('editDetails', workspaceRole, channel);
  const addPeople = () => open({ kind: 'add-members', channel });
  const creator = members?.find(
    (member) => member.userId === channel.createdById
  );
  const isStarter =
    creator !== undefined && creator.userId === session?.user.id;
  const starter = isStarter ? 'you' : (creator?.name ?? null);

  return (
    <section className="@container">
      <div className="flex flex-col items-start gap-4.5 px-5 pt-5 pb-3 @2xl:flex-row @2xl:items-center @2xl:gap-9 @2xl:pt-7 @2xl:pb-5">
        {/* Empty seats would say nobody is here, so a failed member list draws no `#`. */}
        {!isLoadingError && (
          <ChannelIntroHash
            visibility={channel.visibility}
            members={members}
            onAdd={canAddPeople ? addPeople : undefined}
          />
        )}
        <div className="max-w-full min-w-0">
          <h2
            className={cn(
              'text-[40px] leading-11 font-semibold tracking-[-0.03em] wrap-anywhere',
              channel.name.length <= LONG_NAME &&
                '@2xl:text-[56px] @2xl:leading-15 @2xl:tracking-[-0.035em]'
            )}
          >
            {channel.name}
          </h2>
          {channel.description && (
            <p className="mt-3 max-w-140 text-base font-normal wrap-anywhere">
              {channel.description}
            </p>
          )}
          <p className="text-muted-foreground mt-2 min-h-5 max-w-140 text-sm wrap-anywhere">
            {!isPending &&
              channelOrigin(channel, {
                starter,
                canAddPeople,
                now: new Date(),
              })}
          </p>
          {(canAddPeople || canEdit) && (
            <div className="mt-4.5 flex flex-wrap gap-1.5">
              {canAddPeople && (
                <Button variant="secondary" size="sm" onClick={addPeople}>
                  Add people
                </Button>
              )}
              {canEdit && (
                <Button
                  variant={canAddPeople ? 'ghost' : 'secondary'}
                  size="sm"
                  onClick={() => open({ kind: 'details', channel })}
                >
                  {channel.description
                    ? 'Edit description'
                    : 'Add a description'}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
