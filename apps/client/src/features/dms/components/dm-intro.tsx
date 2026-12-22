'use client';

import type { DmMember } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { cn } from '@conduit/ui/lib/utils';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { useOpenProfile } from '@/components/open-profile';
import { PresenceLine } from '@/components/presence-dot';
import { UserBubble, userBubbleShape } from '@/components/user-bubble';
import { startedOn } from '@/features/rooms/lib/started-on';
import { sessionQuery } from '@/services/auth/queries';
import { dmTitle } from '@/services/dms/dm-title';
import { useDm } from '@/services/dms/hooks';

import { useDmDialogs } from '../context/dm-dialogs-provider';

/** Two people facing each other. In the self DM both are the viewer. */
function DmIntroPair({ them, you }: { them: DmMember; you: DmMember }) {
  return (
    <div aria-hidden className="relative h-42 w-54 shrink-0">
      <UserBubble person={them} side="theirs" size="lg" />
      <UserBubble
        person={you}
        side="yours"
        size="md"
        className="absolute right-0 bottom-0"
      />
    </div>
  );
}

/** Up to three others and the viewer. Past three, the third bubble counts the rest. */
function DmIntroGroup({ others, you }: { others: DmMember[]; you: DmMember }) {
  const [first, second, third] = others;
  const rest = others.length - 2;

  return (
    <div
      aria-hidden
      className="grid w-54 shrink-0 grid-cols-[auto_auto] justify-start gap-[5px]"
    >
      {first && <UserBubble person={first} side="theirs" size="md" />}
      {second && <UserBubble person={second} side="theirs" size="md" />}
      {rest === 1 && third && (
        <UserBubble
          person={third}
          side="theirs"
          size="sm"
          className="justify-self-end"
        />
      )}
      {rest > 1 && (
        <span
          className={cn(
            'bg-muted text-muted-foreground flex items-center justify-center justify-self-end font-semibold',
            userBubbleShape({ size: 'sm', side: 'theirs' }),
            'text-xl'
          )}
        >
          +{rest}
        </span>
      )}
      <UserBubble person={you} side="yours" size="sm" className="col-start-2" />
    </div>
  );
}

/** The picture beside the name, with what each kind of DM says about itself as children. */
function DmIntroLayout({
  picture,
  title,
  children,
}: {
  picture: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="@container">
      <div className="flex flex-col items-start gap-4.5 px-5 pt-6 pb-3 @2xl:flex-row @2xl:items-center @2xl:gap-8 @2xl:pt-8 @2xl:pb-5">
        {picture}
        <div className="max-w-full min-w-0">
          <h2 className="text-[32px] leading-10 font-semibold tracking-[-0.025em] wrap-anywhere">
            {title}
          </h2>
          {children}
        </div>
      </div>
    </section>
  );
}

function DmIntroText({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground mt-2.5 max-w-130 text-sm">{children}</p>
  );
}

function DmIntroActions({ children }: { children: ReactNode }) {
  return <div className="mt-3.5 flex flex-wrap gap-1.5">{children}</div>;
}

/** The first thing in a DM's log, above its first message. */
export function DmIntro({ roomId }: { roomId: string }) {
  const dm = useDm(roomId);
  const { data: session } = useQuery(sessionQuery);
  const { open } = useDmDialogs();
  const openProfile = useOpenProfile();
  const viewerId = session?.user.id;
  const you = dm?.members.find((member) => member.userId === viewerId);

  if (!dm || !you) return null;

  const others = dm.members.filter((member) => member !== you);
  const [them] = others;
  const title = dmTitle(dm, you.userId);
  const started = `This conversation started ${startedOn(dm.createdAt, new Date())}.`;
  const addPeople = () => open({ kind: 'dm-add-people', roomId });
  const viewDetails = () => open({ kind: 'dm-details', roomId });

  if (!them) {
    return (
      <DmIntroLayout
        title={title}
        picture={<DmIntroPair them={you} you={you} />}
      >
        <DmIntroText>
          Talk to yourself. Jot notes, drafts, and links here. Only you can see
          them.
        </DmIntroText>
      </DmIntroLayout>
    );
  }

  if (others.length === 1) {
    return (
      <DmIntroLayout
        title={title}
        picture={<DmIntroPair them={them} you={you} />}
      >
        <PresenceLine userId={them.userId} />
        <DmIntroText>Just the two of you. {started}</DmIntroText>
        <DmIntroActions>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openProfile?.(them.userId)}
          >
            View profile
          </Button>
          <Button variant="ghost" size="sm" onClick={addPeople}>
            Add people
          </Button>
        </DmIntroActions>
      </DmIntroLayout>
    );
  }

  return (
    <DmIntroLayout
      title={title}
      picture={<DmIntroGroup others={others} you={you} />}
    >
      <DmIntroText>
        Just the {dm.members.length} of you. {started}
      </DmIntroText>
      <DmIntroActions>
        <Button variant="secondary" size="sm" onClick={addPeople}>
          Add people
        </Button>
        <Button variant="ghost" size="sm" onClick={viewDetails}>
          View details
        </Button>
      </DmIntroActions>
    </DmIntroLayout>
  );
}
