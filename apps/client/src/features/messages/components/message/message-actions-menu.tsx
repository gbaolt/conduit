'use client';

import {
  formatMentions,
  type Message,
  plainText,
  type Room,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import { toast } from '@conduit/ui/components/toast';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import {
  IconCircleDot,
  IconCopy,
  IconDots,
  IconLink,
  IconPencil,
  IconPin,
  IconPinnedOff,
  IconTrash,
} from '@tabler/icons-react';
import { use } from 'react';

import { useIssueFiling } from '@/features/issues/context/issue-filing-provider';
import { useTogglePin } from '@/services/messages/hooks';

import { MentionNames } from '../../context/mention-names';
import { messagePath } from '../../lib/message-link';

const copy = (text: string, success: string, failure: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success(success),
    () => toast.error(failure)
  );

/** Truncates to at most `max` UTF-16 code units without splitting a trailing surrogate pair. */
function truncateUtf16(text: string, max: number) {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** The more menu's trigger, with its tooltip. */
export function MessageActionsMoreTrigger() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="More actions"
                className="pointer-coarse:size-9"
              />
            }
          />
        }
      >
        <IconDots />
      </TooltipTrigger>
      <TooltipContent>More actions</TooltipContent>
    </Tooltip>
  );
}

/** The more menu: Copy text, Copy link, Create issue, Pin, Edit and Delete. */
export function MessageActionsMenu({
  message,
  room,
  canPost,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: {
  message: Pick<
    Message,
    'id' | 'roomId' | 'parentId' | 'body' | 'pinnedAt' | 'issueId'
  >;
  room: Pick<Room, 'kind' | 'name'> | undefined;
  canPost: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const names = use(MentionNames);
  const filing = useIssueFiling();
  const togglePin = useTogglePin(message.roomId);
  const pinned = Boolean(message.pinnedAt);

  return (
    <DropdownMenu>
      <MessageActionsMoreTrigger />
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem
          onClick={() =>
            copy(
              plainText(message.body, Object.fromEntries(names)),
              'Message copied',
              'Could not copy the message'
            )
          }
        >
          <IconCopy data-slot="icon" />
          Copy text
        </DropdownMenuItem>
        {room && (
          <DropdownMenuItem
            onClick={() =>
              copy(
                `${window.location.origin}${messagePath({ ...message, kind: room.kind })}`,
                'Link copied',
                'Could not copy the link'
              )
            }
          >
            <IconLink data-slot="icon" />
            Copy link
          </DropdownMenuItem>
        )}
        {filing && !message.issueId && room && (
          <DropdownMenuItem
            onClick={() => {
              const mentionNames = Object.fromEntries(names);
              filing.open({
                messageId: message.id,
                roomId: message.roomId,
                roomKind: room.kind,
                roomName: room.name,
                initialTitle: truncateUtf16(
                  plainText(message.body, mentionNames),
                  256
                ),
                initialDescription: formatMentions(message.body, mentionNames),
              });
            }}
          >
            <IconCircleDot data-slot="icon" />
            Create issue
          </DropdownMenuItem>
        )}
        {canPost && (
          <DropdownMenuItem onClick={() => togglePin(message)}>
            {pinned ? (
              <IconPinnedOff data-slot="icon" />
            ) : (
              <IconPin data-slot="icon" />
            )}
            {pinned ? 'Unpin' : 'Pin'}
          </DropdownMenuItem>
        )}
        {canEdit && (
          <DropdownMenuItem onClick={onEdit}>
            <IconPencil data-slot="icon" />
            Edit
          </DropdownMenuItem>
        )}
        {canDelete && (
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <IconTrash data-slot="icon" />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
