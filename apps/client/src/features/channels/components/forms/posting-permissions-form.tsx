'use client';

import type {
  ChannelAudience,
  ChannelPermissions,
  Room,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { FieldGroup } from '@conduit/ui/components/field';
import { SelectItem } from '@conduit/ui/components/select';
import { toast } from '@conduit/ui/components/toast';
import { useForm } from 'react-hook-form';

import { StatusButton } from '@/components/async/status-button';
import { FormSelect } from '@/components/form/form-select';
import { useSetChannelPermissions } from '@/services/channels/hooks';

const AUDIENCE_ITEMS: { value: ChannelAudience; label: string }[] = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'managers', label: 'Managers and admins' },
];

export const PERMISSIONS: {
  key: keyof ChannelPermissions;
  label: string;
  description?: string;
  says: Record<ChannelAudience, string>;
}[] = [
  {
    key: 'post',
    label: 'Who can post',
    description: 'Also controls who can create and edit issues and canvases.',
    says: {
      everyone:
        'Everyone can post messages and create or edit issues and canvases',
      managers:
        'Only managers and admins can post messages and create or edit issues and canvases',
    },
  },
  {
    key: 'reply',
    label: 'Who can reply in threads',
    says: {
      everyone: 'Everyone can reply to messages',
      managers: 'Only managers and admins can reply to messages',
    },
  },
  {
    key: 'mentionEveryone',
    label: 'Who can use @channel and @here',
    says: {
      everyone: 'Everyone can use @channel and @here',
      managers: 'Only managers and admins can use @channel and @here',
    },
  },
];

export function PostingPermissionsForm({
  channel,
  onDone,
}: {
  channel: Room;
  onDone: () => void;
}) {
  const setPermissions = useSetChannelPermissions();
  const { control, handleSubmit } = useForm<ChannelPermissions>({
    defaultValues: channel.permissions,
  });

  const onSubmit = handleSubmit((permissions) => {
    setPermissions.mutate(
      { roomId: channel.id, permissions },
      { onSuccess: onDone, onError: (error) => toast.error(error.message) }
    );
  });

  return (
    <form className="flex flex-col gap-4 pt-2" onSubmit={onSubmit}>
      <FieldGroup className="gap-3">
        {PERMISSIONS.map(({ key, label, description }) => (
          <FormSelect
            key={key}
            control={control}
            name={key}
            label={label}
            description={description}
            items={AUDIENCE_ITEMS}
            orientation="horizontal"
            size="sm"
            fieldClassName="max-sm:flex-col"
            className="w-full shrink-0 sm:w-48"
          >
            <SelectItem value="everyone">Everyone</SelectItem>
            <SelectItem value="managers">Managers and admins</SelectItem>
          </FormSelect>
        ))}
      </FieldGroup>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="xs" onClick={onDone}>
          Cancel
        </Button>
        <StatusButton
          type="submit"
          size="xs"
          status={setPermissions.isPending ? 'loading' : 'idle'}
        >
          Save
        </StatusButton>
      </div>
    </form>
  );
}
