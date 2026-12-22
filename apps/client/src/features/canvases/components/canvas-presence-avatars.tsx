'use client';

import { cursorColorOf } from '@conduit/contract';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import { type CSSProperties, useSyncExternalStore } from 'react';

import { UserAvatar } from '@/components/user-avatar';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';

import type { NeonYjsProvider } from '../lib/neon-yjs-provider';

const SHOWN = 3;

type Person = {
  id: string;
  name: string;
  image: string | null;
  color: string;
  canWrite: boolean;
};

/**
 * Everyone else on the canvas, once per person however many tabs they have open, ringed in their cursor color.
 * Who someone is comes from the server-set `userId` on their awareness row, never from what their client claims.
 */
export function CanvasPresenceAvatars({
  provider,
}: {
  provider: NeonYjsProvider;
}) {
  const peers = useSyncExternalStore(
    provider.subscribePeers,
    provider.getPeers,
    provider.getPeers
  );
  const { data: members } = useWorkspaceMembers();

  const byId = new Map<string, Person>();
  for (const { userId, canWrite } of peers) {
    const member = members?.find((candidate) => candidate.userId === userId);
    if (!member) continue;
    const seen = byId.get(userId);
    byId.set(userId, {
      id: userId,
      name: member.name,
      image: member.image,
      color: cursorColorOf(userId),
      canWrite: canWrite || !!seen?.canWrite,
    });
  }
  const people = [...byId.values()];

  if (people.length === 0) return null;
  const hidden = people.slice(SHOWN);

  return (
    <div
      role="group"
      aria-label={`${people.length} ${people.length === 1 ? 'other person' : 'other people'} here`}
      className="mx-2 flex items-center -space-x-1.5 pr-1"
    >
      {people.slice(0, SHOWN).map((person) => (
        <Tooltip key={person.id}>
          <TooltipTrigger
            render={
              <span
                style={{ '--presence-color': person.color } as CSSProperties}
                className="animate-canvas-pop-in ring-background rounded-full ring-2"
              />
            }
          >
            <UserAvatar
              name={person.name}
              image={person.image}
              className="size-6 ring-2 ring-(--presence-color)"
            />
          </TooltipTrigger>
          <TooltipContent>
            {person.name}
            {!person.canWrite && ' · Viewing'}
          </TooltipContent>
        </Tooltip>
      ))}
      {hidden.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="animate-canvas-pop-in bg-muted text-muted-foreground ring-background flex size-6 items-center justify-center rounded-full text-[11px] font-medium tabular-nums ring-2" />
            }
          >
            +{hidden.length}
          </TooltipTrigger>
          <TooltipContent>
            {hidden.map((person) => person.name).join(', ')}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
