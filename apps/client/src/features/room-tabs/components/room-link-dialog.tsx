'use client';

import {
  canChannel,
  ROOM_BOOKMARK_TITLE_MAX,
  type RoomBookmark,
  RoomBookmarkUrlSchema,
  RoomFolderNameSchema,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import { FieldGroup } from '@conduit/ui/components/field';
import { SelectItem, SelectSeparator } from '@conduit/ui/components/select';
import { toast } from '@conduit/ui/components/toast';
import { Twemoji } from '@conduit/ui/components/twemoji';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { ORPCError } from '@orpc/client';
import { IconMoodSmile } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { StatusButton } from '@/components/async/status-button';
import { FormBase } from '@/components/form/form-base';
import { FormInput } from '@/components/form/form-input';
import { FormSelect } from '@/components/form/form-select';
import { EmojiPickerButton } from '@/features/messages/components/emoji-picker';
import {
  useAddRoomBookmark,
  useCreateRoomFolder,
} from '@/services/room-tabs/hooks';
import { roomTabsQuery } from '@/services/room-tabs/queries';
import { roomQuery } from '@/services/rooms/queries';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

/** `none` adds the link as its own tab, `new` files it into a folder made on the spot, any other value is a folder id. */
const NO_FOLDER = 'none';
const NEW_FOLDER = 'new';

const RoomLinkFormSchema = z
  .object({
    url: RoomBookmarkUrlSchema,
    title: z
      .string()
      .trim()
      .max(
        ROOM_BOOKMARK_TITLE_MAX,
        `Use ${ROOM_BOOKMARK_TITLE_MAX} characters or fewer.`
      ),
    emoji: z.string().nullable(),
    folder: z.string().min(1, 'Choose a folder.'),
    folderName: z.string(),
  })
  .superRefine(({ folder, folderName }, ctx) => {
    if (folder !== NEW_FOLDER) return;
    const name = RoomFolderNameSchema.safeParse(folderName);
    if (!name.success) {
      ctx.addIssue({
        code: 'custom',
        path: ['folderName'],
        message: name.error.issues[0]?.message ?? 'Enter a folder name.',
      });
    }
  });
type RoomLinkValues = z.infer<typeof RoomLinkFormSchema>;

/** The emoji shown before the link's name: a button that opens the picker and shows the pick. */
function RoomLinkEmojiField({ control }: { control: Control<RoomLinkValues> }) {
  const emoji = useWatch({ control, name: 'emoji' });

  return (
    <FormBase
      control={control}
      name="emoji"
      label="Emoji"
      // The picker button keeps its icon size, so the name field next to it takes the rest of the row.
      className="w-auto shrink-0 *:w-auto"
    >
      {(field) => (
        <EmojiPickerButton
          id={field.id}
          label={emoji ? 'Change emoji' : 'Add emoji'}
          variant="outline"
          size="icon"
          onPick={(value) => field.onChange(value)}
        >
          {emoji ? (
            <Twemoji className="size-4">{emoji}</Twemoji>
          ) : (
            <IconMoodSmile className="text-muted-foreground" />
          )}
        </EmojiPickerButton>
      )}
    </FormBase>
  );
}

/**
 * Adds a link to `roomId`: a URL, an optional display name and emoji, and where it goes. A viewer who may edit
 * tabs can add it as its own tab or into a new folder; anyone who can post can file it into an existing folder.
 * `folderId` starts the form in that folder.
 */
export function RoomLinkForm({
  roomId,
  folderId,
  onDone,
  onCancel,
}: {
  roomId: string;
  folderId?: string;
  onDone: (bookmark: RoomBookmark) => void;
  onCancel: () => void;
}) {
  const workspaceRole = useWorkspaceRole();
  const { data: room } = useQuery(roomQuery(roomId));
  const { data: folders = [] } = useQuery({
    ...roomTabsQuery(roomId),
    select: (state) => state.folders,
  });
  const createFolder = useCreateRoomFolder();
  const addBookmark = useAddRoomBookmark();
  const canEditTabs = !!room && canChannel('editTabs', workspaceRole, room);
  const fallback = canEditTabs ? NO_FOLDER : (folders[0]?.id ?? '');

  const { control, handleSubmit, formState, setError, setValue } =
    useForm<RoomLinkValues>({
      resolver: standardSchemaResolver(RoomLinkFormSchema),
      mode: 'onChange',
      defaultValues: {
        url: '',
        title: '',
        emoji: null,
        folder: folderId ?? fallback,
        folderName: '',
      },
    });
  const folder = useWatch({ control, name: 'folder' });

  const items = [
    ...(canEditTabs ? [{ value: NO_FOLDER, label: 'None' }] : []),
    ...folders.map(({ id, name }) => ({ value: id, label: name })),
    ...(canEditTabs ? [{ value: NEW_FOLDER, label: 'New folder' }] : []),
  ];

  const onSubmit = handleSubmit(async (values) => {
    try {
      let target: string | null = values.folder;
      if (values.folder === NO_FOLDER) target = null;
      if (values.folder === NEW_FOLDER) {
        const created = await createFolder.mutateAsync({
          roomId,
          name: values.folderName,
        });
        // A retry after the link fails files it into this folder instead of making another.
        setValue('folder', created.id);
        target = created.id;
      }
      const bookmark = await addBookmark.mutateAsync({
        kind: 'link',
        roomId,
        folderId: target,
        url: values.url,
        title: values.title || undefined,
        emoji: values.emoji,
      });
      onDone(bookmark);
    } catch (error) {
      if (error instanceof ORPCError && error.code === 'NAME_TAKEN') {
        setError('folderName', { message: error.message });
      } else {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    }
  });

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <FieldGroup className="gap-4">
        <FormInput
          control={control}
          name="url"
          label="URL"
          type="url"
          placeholder="https://"
          autoComplete="off"
          autoFocus
        />
        <div className="flex items-start gap-2">
          <RoomLinkEmojiField control={control} />
          <FormInput
            control={control}
            name="title"
            label="Display name"
            placeholder="Defaults to the site's address"
            autoComplete="off"
            fieldClassName="min-w-0 flex-1"
          />
        </div>
        <FormSelect
          control={control}
          name="folder"
          label="Folder"
          items={items}
          placeholder="Choose a folder"
        >
          {canEditTabs && <SelectItem value={NO_FOLDER}>None</SelectItem>}
          {folders.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
          {canEditTabs && (
            <>
              {folders.length > 0 && <SelectSeparator />}
              <SelectItem value={NEW_FOLDER}>New folder</SelectItem>
            </>
          )}
        </FormSelect>
        {folder === NEW_FOLDER && (
          <FormInput
            control={control}
            name="folderName"
            label="Folder name"
            placeholder="e.g. Design docs"
            autoComplete="off"
          />
        )}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <StatusButton
          type="submit"
          disabled={!formState.isValid}
          status={formState.isSubmitting ? 'loading' : 'idle'}
        >
          Add link
        </StatusButton>
      </DialogFooter>
    </form>
  );
}

/** The Add link dialog. Controlled, so it opens over whatever opened it, such as the details dialog. */
export function RoomLinkDialog({
  roomId,
  folderId,
  open,
  onOpenChange,
  onAdded,
}: {
  roomId: string;
  folderId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded?: (bookmark: RoomBookmark) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add link</DialogTitle>
          <DialogDescription>
            Everyone in the room sees it as a tab, or inside the folder you
            pick.
          </DialogDescription>
        </DialogHeader>
        <RoomLinkForm
          roomId={roomId}
          folderId={folderId}
          onCancel={() => onOpenChange(false)}
          onDone={(bookmark) => {
            onOpenChange(false);
            onAdded?.(bookmark);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
