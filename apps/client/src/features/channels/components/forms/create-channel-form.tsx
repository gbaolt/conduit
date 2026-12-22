'use client';

import type { ChannelSection } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { DialogFooter } from '@conduit/ui/components/dialog';
import { FieldGroup } from '@conduit/ui/components/field';
import { toast } from '@conduit/ui/components/toast';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { isDefinedError } from '@orpc/client';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { StatusButton } from '@/components/async/status-button';
import { FormCheckbox } from '@/components/form/form-checkbox';
import { useCreateChannel } from '@/services/channels/hooks';

import { ChannelNameField } from '../../../rooms/components/channel-name-field';
import { ChannelNameInputSchema } from '../../../rooms/lib/channel-name-input';
import { useCanCreateChannel } from '../../hooks/use-can-create-channel';

const CreateChannelFormSchema = z.object({
  name: ChannelNameInputSchema,
  isPrivate: z.boolean(),
});
type CreateChannelInput = z.input<typeof CreateChannelFormSchema>;
type CreateChannelValues = z.output<typeof CreateChannelFormSchema>;

/** Creates a channel, in `section` when given, and opens it. */
export function CreateChannelForm({
  section,
  onSectionMissing,
  onClose,
}: {
  section?: ChannelSection;
  /** Called when `section` no longer exists, so the caller can drop it. */
  onSectionMissing: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const createChannel = useCreateChannel();
  // A member who cannot create public channels can only make private ones.
  const canCreatePublic = useCanCreateChannel('public');

  const { control, handleSubmit, formState, setError } = useForm<
    CreateChannelInput,
    unknown,
    CreateChannelValues
  >({
    resolver: standardSchemaResolver(CreateChannelFormSchema),
    mode: 'onChange',
    defaultValues: { name: '', isPrivate: !canCreatePublic },
  });

  const onSubmit = handleSubmit(({ name, isPrivate }) => {
    createChannel.mutate(
      {
        name,
        visibility: isPrivate ? 'private' : 'public',
        sectionId: section?.id,
      },
      {
        onSuccess: (channel) => {
          onClose();
          router.push(`/channels/${channel.id}`);
        },
        onError: (error) => {
          if (isDefinedError(error) && error.code === 'NAME_TAKEN') {
            setError('name', { message: error.message });
          } else if (isDefinedError(error) && error.code === 'NOT_FOUND') {
            onSectionMissing();
            toast.error(
              'That section was deleted. You can still create the channel under Channels.'
            );
          } else {
            toast.error(error.message);
          }
        },
      }
    );
  });

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <FieldGroup>
        <ChannelNameField control={control} name="name" />
        {canCreatePublic ? (
          <FormCheckbox
            control={control}
            name="isPrivate"
            label="Make private"
            description="Only people you add can find and read it."
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            Only admins can create public channels, so this channel will be
            private.
          </p>
        )}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <StatusButton
          type="submit"
          disabled={!formState.isValid}
          status={createChannel.isPending ? 'loading' : 'idle'}
        >
          Create channel
        </StatusButton>
      </DialogFooter>
    </form>
  );
}
