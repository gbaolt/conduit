'use client';

import type { Message } from '@conduit/contract';
import { Toggle } from '@conduit/ui/components/toggle';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { cn } from '@conduit/ui/lib/utils';
import { IconMoodPlus } from '@tabler/icons-react';
import { use } from 'react';

import { useToggleReaction } from '@/services/messages/hooks';

import { MentionNames } from '../../context/mention-names';
import { reactorLabel } from '../../lib/reactors';
import { ReactionPickerButton } from './reaction-picker';

/** The reaction pills under a message, and the `+` that adds another emoji. Nothing renders without a reaction. */
export function MessageReactions({
  message,
  viewerId,
  canReact,
}: {
  message: Pick<Message, 'id' | 'roomId' | 'reactions'>;
  viewerId: string | null;
  canReact: boolean;
}) {
  const names = use(MentionNames);
  const toggle = useToggleReaction(message.roomId);
  const entries = Object.entries(message.reactions);
  if (entries.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1 pt-1">
      {entries.map(([emoji, userIds]) => {
        const reacted = viewerId !== null && userIds.includes(viewerId);
        return (
          <Tooltip key={emoji}>
            <TooltipTrigger
              render={
                <Toggle
                  disabled={!canReact}
                  pressed={reacted}
                  onPressedChange={() => toggle(message, emoji)}
                  aria-label={`React ${emoji}, ${userIds.length}`}
                  className={cn(
                    'focus-visible:ring-ring/50 h-6 min-w-0 gap-1 rounded-full border px-2 text-xs font-normal tabular-nums focus-visible:ring-3 disabled:pointer-events-auto disabled:opacity-100 pointer-coarse:h-8 pointer-coarse:px-2.5',
                    reacted
                      ? 'border-primary bg-primary/10 text-foreground hover:bg-primary/10 aria-pressed:bg-primary/10'
                      : 'border-border hover:bg-muted'
                  )}
                />
              }
            >
              <Twemoji className="m-0 size-4 align-middle">{emoji}</Twemoji>
              {userIds.length}
            </TooltipTrigger>
            <TooltipContent>
              {reactorLabel(userIds, names, viewerId)}
            </TooltipContent>
          </Tooltip>
        );
      })}
      {canReact && (
        <ReactionPickerButton
          label="Add reaction"
          variant="outline"
          className="h-6 rounded-full px-2 pointer-coarse:h-8 pointer-coarse:px-2.5"
          onPick={(emoji) => toggle(message, emoji)}
        >
          <IconMoodPlus className="size-4" />
        </ReactionPickerButton>
      )}
    </div>
  );
}
