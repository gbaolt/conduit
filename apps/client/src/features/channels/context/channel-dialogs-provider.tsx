'use client';

import type { ChannelSection, Room, RoomFolder } from '@conduit/contract';
import { createContext, type ReactNode, use, useMemo, useState } from 'react';

import { RoomFolderDialog } from '@/features/rooms/components/room-tabs/room-folder-dialog';
import { RoomLinkDialog } from '@/features/rooms/components/room-tabs/room-link-dialog';

import { AddMembersDialog } from '../components/dialogs/add-members-dialog';
import { ArchiveChannelDialog } from '../components/dialogs/archive-channel-dialog';
import { ChangeVisibilityDialog } from '../components/dialogs/change-visibility-dialog';
import {
  ChannelDetailsDialog,
  type ChannelDetailsTab,
} from '../components/dialogs/channel-details-dialog';
import { CreateChannelDialog } from '../components/dialogs/create-channel-dialog';
import { DeleteChannelDialog } from '../components/dialogs/delete-channel-dialog';
import { SectionNameDialog } from '../components/dialogs/section-name-dialog';

/** Every dialog the channel UI can open. A new dialog adds one member here and one case in `OpenChannelDialog`. */
export type ChannelDialog =
  /** Files the new channel in `section`, or under Channels when there is none. */
  | { kind: 'create'; section?: ChannelSection }
  | { kind: 'delete'; channel: Room }
  /** `renaming` opens with the channel name already in edit. */
  | {
      kind: 'details';
      channel: Room;
      tab?: ChannelDetailsTab;
      renaming?: boolean;
    }
  | { kind: 'add-members'; channel: Room }
  /** Archives an active channel and unarchives an archived one. */
  | { kind: 'archive'; channel: Room }
  | { kind: 'visibility'; channel: Room }
  /** Renames `section`, or creates one (and moves `channel` into it) when there is no `section`. */
  | { kind: 'section-name'; section?: ChannelSection; channel?: Room }
  /** Adds a link to the room's tabs, or into `folderId` when given. */
  | { kind: 'add-link'; roomId: string; folderId?: string }
  /** Renames `folder`, or creates a folder in the room when there is no `folder`. */
  | { kind: 'folder-name'; roomId: string; folder?: RoomFolder };

type ChannelDialogsValue = {
  open: (dialog: ChannelDialog) => void;
  close: () => void;
};

const ChannelDialogsContext = createContext<ChannelDialogsValue | null>(null);

function OpenChannelDialog({ dialog }: { dialog: ChannelDialog }) {
  const { close } = useChannelDialogs();
  const onOpenChange = (open: boolean) => !open && close();

  switch (dialog.kind) {
    case 'create':
      return <CreateChannelDialog section={dialog.section} />;
    case 'delete':
      return <DeleteChannelDialog channel={dialog.channel} />;
    case 'details':
      return (
        <ChannelDetailsDialog
          channel={dialog.channel}
          tab={dialog.tab}
          renaming={dialog.renaming}
        />
      );
    case 'add-members':
      return <AddMembersDialog channel={dialog.channel} />;
    case 'archive':
      return <ArchiveChannelDialog channel={dialog.channel} />;
    case 'visibility':
      return <ChangeVisibilityDialog channel={dialog.channel} />;
    case 'section-name':
      return (
        <SectionNameDialog section={dialog.section} channel={dialog.channel} />
      );
    case 'add-link':
      return (
        <RoomLinkDialog
          open
          roomId={dialog.roomId}
          folderId={dialog.folderId}
          onOpenChange={onOpenChange}
        />
      );
    case 'folder-name':
      return (
        <RoomFolderDialog
          open
          roomId={dialog.roomId}
          folder={dialog.folder}
          onOpenChange={onOpenChange}
        />
      );
  }
}

export function ChannelDialogsProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<ChannelDialog | null>(null);
  const value = useMemo<ChannelDialogsValue>(
    () => ({ open: setDialog, close: () => setDialog(null) }),
    []
  );

  return (
    <ChannelDialogsContext.Provider value={value}>
      {children}
      {dialog && <OpenChannelDialog dialog={dialog} />}
    </ChannelDialogsContext.Provider>
  );
}

export function useChannelDialogs() {
  const context = use(ChannelDialogsContext);

  if (!context) {
    throw new Error(
      'useChannelDialogs must be used within ChannelDialogsProvider'
    );
  }

  return context;
}
