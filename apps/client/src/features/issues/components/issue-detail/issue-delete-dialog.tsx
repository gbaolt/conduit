import type { Issue } from '@conduit/contract';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@conduit/ui/components/alert-dialog';
import { toast } from '@conduit/ui/components/toast';

import { StatusButton } from '@/components/async/status-button';
import { useDeleteIssue } from '@/services/issues/hooks';

/** Confirms deleting an issue with its card and thread. A conflict closes the dialog so the refreshed issue shows. */
export function IssueDeleteDialog({
  issue,
  roomName,
  replyCount,
  open,
  onOpenChange,
  onDeleted,
}: {
  issue: Issue;
  roomName: string;
  replyCount: number | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const { mutate, isPending } = useDeleteIssue();
  const replies =
    replyCount === undefined
      ? 'its replies'
      : `all ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {issue.key}?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes “{issue.title}”, its card in #{roomName},
            and {replies} in its thread.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="rounded-b-lg">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <StatusButton
            variant="destructive"
            status={isPending ? 'loading' : 'idle'}
            data-agent-confirm={`Deletes ${issue.key}, its card and every reply in its thread`}
            onClick={() =>
              mutate(
                { id: issue.id, expectedRevision: issue.revision },
                {
                  onSuccess: onDeleted,
                  onError: (error) => {
                    onOpenChange(false);
                    toast.error(error.message);
                  },
                }
              )
            }
          >
            Delete issue
          </StatusButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
