'use client';

import { type RoomFolder, RoomFolderNameSchema } from '@conduit/contract';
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
import { isDefinedError } from '@orpc/client';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { StatusButton } from '@/components/async/status-button';
import { FormInput } from '@/components/form/form-input';
import {
  useCreateRoomFolder,
  useRenameRoomFolder,
} from '@/services/room-tabs/hooks';

const RoomFolderFormSchema = z.object({ name: RoomFolderNameSchema });
type RoomFolderValues = z.infer<typeof RoomFolderFormSchema>;

/**
 * Names a folder: renames `folder`, or creates a folder in `roomId` when there is none. A name already used in the
 * room shows under the field. `onDone` gets the saved folder; `onCancel` leaves without saving.
 */
export function RoomFolderForm({
  roomId,
  folder,
  onDone,
  onCancel,
}: {
  roomId: string;
  folder?: RoomFolder;
  onDone: (folder: RoomFolder) => void;
  onCancel: () => void;
}) {
  const create = useCreateRoomFolder();
  const rename = useRenameRoomFolder();
  const { control, handleSubmit, formState, setError } =
    useForm<RoomFolderValues>({
      resolver: standardSchemaResolver(RoomFolderFormSchema),
      mode: 'onChange',
      defaultValues: { name: folder?.name ?? '' },
    });

  const onError = (error: Error, nameTaken: boolean) => {
    if (nameTaken) setError('name', { message: error.message });
    else toast.error(error.message);
  };

  const onSubmit = handleSubmit(({ name }) => {
    if (folder) {
      rename.mutate(
        { folderId: folder.id, name },
        {
          onSuccess: onDone,
          onError: (error) =>
            onError(
              error,
              isDefinedError(error) && error.code === 'NAME_TAKEN'
            ),
        }
      );
      return;
    }
    create.mutate(
      { roomId, name },
      {
        onSuccess: onDone,
        onError: (error) =>
          onError(error, isDefinedError(error) && error.code === 'NAME_TAKEN'),
      }
    );
  });

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <FormInput
        control={control}
        name="name"
        label="Name"
        placeholder="e.g. Design docs"
        autoComplete="off"
        autoFocus
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <StatusButton
          type="submit"
          disabled={!formState.isValid}
          status={(folder ? rename : create).isPending ? 'loading' : 'idle'}
        >
          {folder ? 'Rename folder' : 'Create folder'}
        </StatusButton>
      </DialogFooter>
    </form>
  );
}

/** The New folder and Rename folder dialog. Controlled, so it opens over whatever opened it. */
export function RoomFolderDialog({
  roomId,
  folder,
  open,
  onOpenChange,
  onSaved,
}: {
  roomId: string;
  folder?: RoomFolder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (folder: RoomFolder) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{folder ? 'Rename folder' : 'New folder'}</DialogTitle>
        </DialogHeader>
        <RoomFolderForm
          roomId={roomId}
          folder={folder}
          onCancel={() => onOpenChange(false)}
          onDone={(saved) => {
            onOpenChange(false);
            onSaved?.(saved);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
