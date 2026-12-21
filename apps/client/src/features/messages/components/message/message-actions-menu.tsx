'use client';

import {
  formatMentions,
  type Message,
  plainText,
  type Room,
} from '@conduit/contract';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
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
import { use, useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { IssueComposerDialog } from '@/features/issues/components/dialogs/issue-composer-dialog';
import { useIssueFiling } from '@/features/issues/components/dialogs/issue-filing-store';
import { useDeleteMessage, useTogglePin } from '@/services/messages/hooks';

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

/** The more menu: Copy text, Copy link, Create issue, Pin, Edit and Delete, with the dialogs they open. */
export function MessageActionsMenu({
  message,
  room,
  canPost,
  canEdit,
  canDelete,
  onEdit,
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
}) {
  const names = use(MentionNames);
  const [confirming, setConfirming] = useState(false);
  const [filing, setFiling] = useIssueFiling(message.id);
  const deleteMessage = useDeleteMessage(message.roomId);
  const togglePin = useTogglePin(message.roomId);
  const pinned = Boolean(message.pinnedAt);
  const mentionNames = filing ? Object.fromEntries(names) : null;
  const composerSource =
    filing && !message.issueId && room && mentionNames
      ? {
          messageId: message.id,
          roomId: message.roomId,
          roomKind: room.kind,
          roomName: room.name,
          initialTitle: truncateUtf16(
            plainText(message.body, mentionNames),
            256
          ),
          initialDescription: formatMentions(message.body, mentionNames),
        }
      : undefined;

  return (
    <>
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
          {!message.issueId && room && (
            <DropdownMenuItem onClick={() => setFiling(true)}>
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
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setConfirming(true)}
            >
              <IconTrash data-slot="icon" />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {!message.issueId && room && (
        <IssueComposerDialog
          open={filing}
          onOpenChange={setFiling}
          source={composerSource}
        />
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this message?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears for everyone in the conversation. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <StatusButton
              variant="destructive"
              status={deleteMessage.isPending ? 'loading' : 'idle'}
              onClick={() =>
                deleteMessage.mutate(
                  { messageId: message.id },
                  { onSuccess: () => setConfirming(false) }
                )
              }
            >
              Delete message
            </StatusButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
