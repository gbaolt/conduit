'use client';

import * as UI from '@conduit/ui/components/message';

import { UserAvatar } from '@/components/user-avatar';
import { useTypers } from '@/services/activity/hooks';
import { useWorkspaceMembers } from '@/services/workspaces/hooks';

import type { Author } from '../message/message';

function typingText(names: readonly string[]) {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} is typing`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing`;
  return 'Several people are typing';
}

function TypingAvatars({ authors }: { authors: readonly Author[] }) {
  const [first, second] = authors;
  if (!first) return null;

  if (!second) {
    return (
      <UserAvatar
        name={first.name}
        image={first.image}
        className="size-9 rounded-md"
      />
    );
  }

  return (
    <span aria-hidden="true" className="relative block size-9">
      <UserAvatar
        name={first.name}
        image={first.image}
        className="absolute top-0 left-0 size-6 rounded-md text-[10px]"
      />
      <UserAvatar
        name={second.name}
        image={second.image}
        className="ring-pane absolute right-0 bottom-0 size-6 rounded-md text-[10px] ring-2"
      />
    </span>
  );
}

/**
 * Who is typing, rendered at the end of the conversation log using the `log` message variant so it lines up
 * with real messages and slides into the same slot they land in.
 */
export function ConversationTyping({
  roomId,
  parentId,
}: {
  roomId: string;
  parentId?: string;
}) {
  const typers = useTypers(roomId, parentId);
  const { data: members } = useWorkspaceMembers();

  if (typers.length === 0) return null;

  const authors: Author[] = typers.map((userId) => {
    const member = members?.find((m) => m.userId === userId);
    return {
      name: member?.name ?? 'Someone',
      image: member?.image ?? null,
    };
  });
  const text = typingText(authors.map((author) => author.name));

  return (
    <UI.Message
      variant="log"
      className="animate-in fade-in-0 slide-in-from-bottom-1 motion-reduce:slide-in-from-bottom-0 items-center px-5 pt-2 duration-150 ease-out"
    >
      <UI.MessageAvatar className="flex items-center">
        <TypingAvatars authors={authors} />
      </UI.MessageAvatar>
      <UI.MessageContent className="flex items-center">
        <UI.TypingIndicator>{text}</UI.TypingIndicator>
      </UI.MessageContent>
    </UI.Message>
  );
}
