'use client';

import type { ChannelSection } from '@conduit/contract';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@conduit/ui/components/dialog';

import { useChannelDialogs } from '../../context/channel-dialogs-provider';
import { CreateChannelForm } from '../forms/create-channel-form';

export function CreateChannelDialog({ section }: { section?: ChannelSection }) {
  const { open, close } = useChannelDialogs();

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a channel</DialogTitle>
          <DialogDescription>
            Channels are where your team talks about a topic.
            {section && ` This one goes in your ${section.name} section.`}
          </DialogDescription>
        </DialogHeader>
        <CreateChannelForm
          section={section}
          onSectionMissing={() => open({ kind: 'create' })}
          onClose={close}
        />
      </DialogContent>
    </Dialog>
  );
}
