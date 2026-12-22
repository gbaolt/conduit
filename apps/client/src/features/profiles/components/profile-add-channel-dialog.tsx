'use client';

import type { Room, WorkspaceMember } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  comboboxVisibleItems,
} from '@conduit/ui/components/combobox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';
import { toast } from '@conduit/ui/components/toast';
import { useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { useAddChannelMembers } from '@/services/channels/hooks';

export function ProfileAddChannelDialog({
  person,
  channels,
  onClose,
}: {
  person: WorkspaceMember;
  channels: Room[];
  onClose: () => void;
}) {
  const addMembers = useAddChannelMembers();
  const [selected, setSelected] = useState<Room | null>(null);
  const firstName = person.name.split(' ')[0];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add {firstName} to a channel</DialogTitle>
        </DialogHeader>
        <Combobox
          autoHighlight
          items={channels.map((channel) => ({
            value: channel,
            label: channel.name,
          }))}
          value={selected}
          onValueChange={setSelected}
          itemToValue={(channel) => channel.id}
          itemToLabel={(channel) => channel.name}
          isItemEqualToValue={(a: Room, b: Room) => a.id === b.id}
        >
          <ComboboxInput
            autoFocus
            aria-label="Search channels"
            placeholder="Search channels"
            className="w-full"
          />
          <ComboboxContent>
            <ComboboxEmpty>No channels match.</ComboboxEmpty>
            <ComboboxList>
              {(state) =>
                comboboxVisibleItems(state.items, channels).map((channel) => (
                  <ComboboxItem key={channel.id} value={channel}>
                    #{channel.name}
                  </ComboboxItem>
                ))
              }
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <StatusButton
            disabled={!selected}
            status={addMembers.isPending ? 'loading' : 'idle'}
            onClick={() => {
              if (!selected) return;
              addMembers.mutate(
                { roomId: selected.id, userIds: [person.userId] },
                {
                  onSuccess: () => {
                    onClose();
                    toast.success(`Added ${firstName} to #${selected.name}`);
                  },
                  onError: (error) => toast.error(error.message),
                }
              );
            }}
          >
            Add
          </StatusButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
