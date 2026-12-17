'use client';

import { type RoomBookmark, RoomBookmarkTitleSchema } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import { toast } from '@conduit/ui/components/toast';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { StatusButton } from '@/components/async/status-button';
import { FormInput } from '@/components/form/form-input';
import { useUpdateRoomBookmark } from '@/services/room-tabs/hooks';

const RoomTabBookmarkFormSchema = z.object({ title: RoomBookmarkTitleSchema });
type RoomTabBookmarkValues = z.infer<typeof RoomTabBookmarkFormSchema>;

function RoomTabBookmarkForm({
  bookmark,
  onDone,
}: {
  bookmark: RoomBookmark;
  onDone: () => void;
}) {
  const update = useUpdateRoomBookmark();
  const { control, handleSubmit, formState } = useForm<RoomTabBookmarkValues>({
    resolver: standardSchemaResolver(RoomTabBookmarkFormSchema),
    mode: 'onChange',
    defaultValues: { title: bookmark.title },
  });

  const onSubmit = handleSubmit(({ title }) =>
    update.mutate(
      { bookmarkId: bookmark.id, title },
      { onSuccess: onDone, onError: (error) => toast.error(error.message) }
    )
  );

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <FormInput
        control={control}
        name="title"
        label="Name"
        autoComplete="off"
        autoFocus
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <StatusButton
          type="submit"
          disabled={!formState.isValid}
          status={update.isPending ? 'loading' : 'idle'}
        >
          Rename
        </StatusButton>
      </DialogFooter>
    </form>
  );
}

/** Renames a link, canvas or file filed in a folder. It is open while `bookmark` is set. */
export function RoomTabBookmarkDialog({
  bookmark,
  onClose,
}: {
  bookmark: RoomBookmark | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!bookmark} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename item</DialogTitle>
        </DialogHeader>
        {bookmark && (
          <RoomTabBookmarkForm
            key={bookmark.id}
            bookmark={bookmark}
            onDone={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
