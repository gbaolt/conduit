'use client';

import type { Message } from '@conduit/contract';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';

import { StatusButton } from '@/components/async/status-button';
import { useDeleteMessage } from '@/services/messages/hooks';

/** Confirms deleting a message for everyone in the conversation. */
export function MessageDeleteDialog({
  message,
  open,
  onOpenChange,
}: {
  message: Pick<Message, 'id' | 'roomId'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { mutate, isPending } = useDeleteMessage(message.roomId);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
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
            status={isPending ? 'loading' : 'idle'}
            onClick={() =>
              mutate(
                { messageId: message.id },
                { onSuccess: () => onOpenChange(false) }
              )
            }
          >
            Delete message
          </StatusButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
